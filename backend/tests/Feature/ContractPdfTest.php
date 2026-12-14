<?php

namespace Tests\Feature;

use App\Domain\Repositories\ContractRepository;
use App\Domain\Repositories\QuotationRepository;
use Illuminate\Support\Carbon;

class ContractPdfTest extends ApiTestCase
{
    private function contractId(): string
    {
        $quotation = $this->createQuotation();

        return $this->postJson('/api/v1/contracts', [
            'quotation_id' => $quotation['id'],
            'carrier_id' => $quotation['results'][0]['carrier_id'],
        ], $this->authHeaders())->json('data.id');
    }

    public function test_pdf_dates_match_the_pickup_number_at_night(): void
    {
        // 01:30 UTC = 22:30 do dia anterior em Brasília: número, data da
        // solicitação e "gerado em" têm que contar o mesmo dia.
        $this->travelTo(Carbon::today('UTC')->setTime(1, 30));
        $brazil = now('America/Sao_Paulo');

        $contract = app(ContractRepository::class)->findById($this->contractId());
        $html = view('pdf.solicitacao-coleta', [
            'contract' => $contract,
            'quotation' => app(QuotationRepository::class)->findById($contract->quotationId),
            'cte_number' => 'Aguardando Transportadora',
        ])->render();

        $this->assertStringContainsString('Nº SC-'.$brazil->format('Ymd').'-', $html);
        $this->assertStringContainsString('Data da Solicitação: '.$brazil->format('d/m/Y'), $html);
        $this->assertStringContainsString('Validade: '.$brazil->copy()->addDays(7)->format('d/m/Y'), $html);
        $this->assertStringContainsString('Gerado em: '.$brazil->format('d/m/Y').' às 22:30', $html);
    }

    public function test_pdf_is_generated_with_the_logo(): void
    {
        $response = $this->get("/api/v1/contracts/{$this->contractId()}/pdf", $this->authHeaders());

        $response->assertOk();
        $this->assertSame('application/pdf', $response->headers->get('content-type'));

        // O logo entra como imagem embutida: o dompdf marca o PDF como tendo
        // recurso de imagem. Sem o arquivo, o template cairia no título em texto.
        $this->assertFileExists(public_path('logo.png'));

        // O dompdf devolve o PDF pronto (não streamed). Imagem embutida aparece
        // como objeto /Image no corpo — sem ela, o template cairia no título em
        // texto e o marcador não existiria.
        $this->assertStringContainsString('/Image', $response->getContent());
    }

    public function test_pdf_of_another_tenant_is_not_accessible(): void
    {
        $id = $this->contractId();
        $other = $this->createTenant('pdf@interlinked.io', 'Outro');

        $this->get("/api/v1/contracts/{$id}/pdf", $this->authHeaders($other['token']))
            ->assertStatus(404);
    }
}
