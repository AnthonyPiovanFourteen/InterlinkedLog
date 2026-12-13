<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Mailgun, Postmark, AWS and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'token' => env('POSTMARK_TOKEN'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'resend' => [
        'key' => env('RESEND_KEY'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

    // Chat com IA dentro da plataforma, por qualquer API no formato da OpenAI.
    // openrouter (padrão, modelo openrouter/free) ou gemini (Google AI
    // Studio, gemini-flash-latest); custom exige LLM_BASE_URL e LLM_MODEL.
    // Sem LLM_API_KEY, o chat responde por regras — a demonstração funciona
    // sem conta.
    'llm' => [
        'provider' => env('LLM_PROVIDER', 'openrouter'),
        'api_key' => env('LLM_API_KEY'),
        'model' => env('LLM_MODEL'),
        'base_url' => env('LLM_BASE_URL'),
        // Provedor de reserva: entra quando o principal falha (rede, 5xx,
        // limite etc.). Sem as duas variáveis, não há reserva.
        'fallback_provider' => env('LLM_FALLBACK_PROVIDER'),
        'fallback_api_key' => env('LLM_FALLBACK_API_KEY'),
        'fallback_model' => env('LLM_FALLBACK_MODEL'),
        'fallback_base_url' => env('LLM_FALLBACK_BASE_URL'),
        'timeout' => (float) env('LLM_TIMEOUT', 60),
        // Chamadas ao provedor por empresa por hora (a chave é da plataforma
        // toda). Acima disso, aquela empresa é atendida pelas regras.
        'company_calls_per_hour' => (int) env('LLM_COMPANY_CALLS_PER_HOUR', 100),
    ],

];
