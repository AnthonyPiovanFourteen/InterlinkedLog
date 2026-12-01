<?php

namespace App\Infrastructure\Support;

use App\Domain\Entities\SupportConversation;
use App\Domain\Entities\SupportReply;
use App\Domain\Services\SupportAssistant;
use DomainException;
use Illuminate\Support\Facades\Cache;

/**
 * Chat sem modelo de linguagem: reconhece os pedidos mais comuns por
 * palavra-chave e usa a mesma SupportToolbox da IA.
 *
 * Responde quando não há LLM_API_KEY (demonstração sem conta) e quando o
 * provedor de IA falha — o usuário não fica sem resposta.
 */
class RuleBasedSupportAssistant implements SupportAssistant
{
    public function __construct(private SupportToolbox $tools) {}

    public function answer(SupportConversation $conversation, string $message): SupportReply
    {
        $text = $this->fold($message);

        // "contratar N" só vale logo depois da cotação que mostrou as opções:
        // qualquer outra mensagem invalida a cotação guardada.
        if (! preg_match('/^contratar\s+\d/', $text)) {
            $this->forgetPendingQuote($conversation->id);
        }

        try {
            if (preg_match('/\b(atendente|humano|pessoa|administrador|avaria|extravi\w*|cobranca)\b/', $text)) {
                $this->tools->run($conversation, SupportToolbox::TOOL_HANDOFF, ['motivo' => 'Pedido do usuário']);

                return new SupportReply('Certo! Passei sua conversa para o administrador da empresa, que continua por aqui.', true);
            }
            if (preg_match('/^contratar\s+(\d)/', $text, $m)) {
                return $this->contract($conversation, (int) $m[1]);
            }
            if (preg_match('/\b(cot\w*|frete|quanto custa)\b/', $text)) {
                return $this->quote($conversation, $message);
            }
            if (preg_match('/\b(contratac\w*|contratos|em andamento|em transito|pendentes)\b/', $text)) {
                return new SupportReply($this->formatList($this->tools->run($conversation, SupportToolbox::TOOL_LIST, ['status' => 'em_andamento'])));
            }

            $reference = $this->reference($message);
            if ($reference !== null) {
                return new SupportReply($this->formatTracking($this->tools->run($conversation, SupportToolbox::TOOL_TRACK, ['referencia' => $reference])));
            }
        } catch (DomainException $e) {
            return new SupportReply($e->getMessage().'.');
        }

        return new SupportReply($this->menu());
    }

    /** A IA respondeu depois da cotação das regras: "contratar N" não vale mais para ela. */
    public function forgetPendingQuote(string $conversationId): void
    {
        Cache::forget("support_quote:{$conversationId}");
    }

    private function quote(SupportConversation $conversation, string $message): SupportReply
    {
        preg_match_all('/\b\d{5}-?\d{3}\b/', $message, $ceps);
        $weight = preg_match('/(\d[\d.]*(?:,\d+)?)\s*(?:kg|quilos?)/i', $message, $w) ? $this->brNumber($w[1]) : null;
        $value = preg_match('/r\$\s*([\d.]+(?:,\d{1,2})?)/i', $message, $v)
            ? (float) str_replace(['.', ','], ['', '.'], $v[1])
            : null;

        if (count($ceps[0]) < 2 || $weight === null || $value === null) {
            return new SupportReply(
                "Para cotar, me mande numa mensagem só: CEP de origem, CEP de destino, peso e valor da mercadoria.\n"
                .'Exemplo: *cotar 17500-000 para 86020-000, 30 kg, R$ 2.500,00*'
            );
        }

        $quote = $this->tools->run($conversation, SupportToolbox::TOOL_QUOTE, [
            'cep_origem' => $ceps[0][0],
            'cep_destino' => $ceps[0][1],
            'peso_kg' => $weight,
            'valor_mercadoria' => $value,
            'volumes' => 1,
            'numero_nf' => '',
        ]);

        if ($quote['opcoes'] === []) {
            return new SupportReply("Nenhuma transportadora com tabela para {$quote['origem']} → {$quote['destino']}. ".$quote['observacao'], acted: true);
        }

        $options = array_slice($quote['opcoes'], 0, 3);
        Cache::put("support_quote:{$conversation->id}", ['cotacao_id' => $quote['cotacao_id'], 'opcoes' => $options], now()->addHours(2));

        $lines = [
            "Cotação {$quote['origem']} → {$quote['destino']}, ".number_format($quote['peso_kg'], 2, ',', '.').' kg, mercadoria de '
            .$this->money($quote['valor_mercadoria']).' (válida até '.$this->date($quote['valida_ate']).'):',
        ];
        foreach ($options as $i => $option) {
            $tags = array_filter([
                $option['melhor_preco'] ? 'mais barata' : null,
                $option['melhor_prazo'] ? 'mais rápida' : null,
            ]);
            $lines[] = ($i + 1).'. *'.$option['transportadora'].'* — '.$this->money($option['valor'])
                .', '.$option['prazo_dias'].' dia(s)'.($tags ? ' ('.implode(', ', $tags).')' : '');
        }
        $lines[] = '';
        $lines[] = 'Para contratar, responda *contratar* e o número da opção. Ex.: *contratar 1*';

        return new SupportReply(implode("\n", $lines), acted: true);
    }

    private function contract(SupportConversation $conversation, int $option): SupportReply
    {
        $quote = Cache::get("support_quote:{$conversation->id}");
        $chosen = $quote['opcoes'][$option - 1] ?? null;

        if (! $chosen) {
            return new SupportReply('Não encontrei essa opção. Faça uma cotação primeiro e responda *contratar* com o número da opção.');
        }

        // "contratar N" como a mensagem seguinte à cotação (qualquer outra
        // apaga a cotação guardada) é a confirmação explícita do usuário.
        $contract = $this->tools->contractConfirmedByUser($conversation, $quote['cotacao_id'], $chosen['transportadora_id']);
        $this->forgetPendingQuote($conversation->id);

        return new SupportReply(
            "Frete contratado com *{$contract['transportadora']}* por ".$this->money($contract['valor'])
            .", prazo de {$contract['prazo_dias']} dia(s).\nSolicitação de coleta: *{$contract['documento']}*",
            acted: true,
        );
    }

    private function formatTracking(array $result): string
    {
        if (! $result['encontrado']) {
            return $result['mensagem'].'. Confira o número e me mande de novo.';
        }

        $blocks = [];
        foreach ($result['entregas'] as $delivery) {
            $lines = [
                "NF {$delivery['nf']} · *{$delivery['status']}*",
                "{$delivery['origem']} → {$delivery['destino']}, pela {$delivery['transportadora']} · ".$this->money((float) $delivery['valor']),
            ];
            if ($delivery['previsao_entrega']) {
                $lines[] = 'Previsão de entrega: '.$this->date($delivery['previsao_entrega']);
            }
            foreach (array_slice($delivery['eventos'], 0, 3) as $event) {
                $lines[] = '- '.$this->date($event['data'])." {$event['hora']}: {$event['titulo']}";
            }
            $blocks[] = implode("\n", $lines);
        }

        return implode("\n\n", $blocks);
    }

    private function formatList(array $result): string
    {
        if ($result['total'] === 0) {
            return 'Nenhuma contratação em andamento.';
        }

        $lines = ["{$result['total']} contratação(ões) em andamento:"];
        foreach (array_slice($result['contratacoes'], 0, 5) as $c) {
            $lines[] = "- {$c['documento']} · NF {$c['nf']} · {$c['transportadora']} → {$c['destino']} · *{$c['status']}*";
        }

        return implode("\n", $lines);
    }

    private function menu(): string
    {
        return "Olá! Posso ajudar com:\n"
            ."- *Rastrear*: me mande o número da NF ou da solicitação de coleta\n"
            ."- *Cotar*: cotar 17500-000 para 86020-000, 30 kg, R$ 2.500,00\n"
            ."- *Contratações em andamento*\n"
            .'- *Atendente*: passar para o administrador da empresa';
    }

    /** Número de NF, SC-... ou CT-e na mensagem. */
    private function reference(string $message): ?string
    {
        if (preg_match('/\bSC-\d{8}-\d{4}\b/i', $message, $m)) {
            return strtoupper($m[0]);
        }
        if (preg_match('/\b\d{3,9}\b/', $message, $m)) {
            return $m[0];
        }

        return null;
    }

    /** "1.200" e "1.200,5" no formato brasileiro; "30.5" com ponto decimal. */
    private function brNumber(string $value): float
    {
        if (str_contains($value, ',') || preg_match('/^\d{1,3}(\.\d{3})+$/', $value)) {
            return (float) str_replace(['.', ','], ['', '.'], $value);
        }

        return (float) $value;
    }

    private function fold(string $text): string
    {
        return strtr(mb_strtolower(trim($text)), [
            'á' => 'a', 'à' => 'a', 'â' => 'a', 'ã' => 'a', 'é' => 'e', 'ê' => 'e',
            'í' => 'i', 'ó' => 'o', 'ô' => 'o', 'õ' => 'o', 'ú' => 'u', 'ç' => 'c',
        ]);
    }

    private function money(float $value): string
    {
        return 'R$ '.number_format($value, 2, ',', '.');
    }

    private function date(string $isoDate): string
    {
        $time = strtotime($isoDate);

        return $time ? date('d/m/Y', $time) : $isoDate;
    }
}
