<?php

namespace App\Domain\Services;

use App\Domain\Entities\SupportConversation;
use App\Domain\Entities\SupportReply;

/**
 * Quem responde o chat: a IA (qualquer provedor no formato da OpenAI, com
 * ferramentas sobre os dados da empresa) ou, sem LLM_API_KEY, o assistente por
 * regras.
 */
interface SupportAssistant
{
    public function answer(SupportConversation $conversation, string $message): SupportReply;
}
