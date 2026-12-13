<!DOCTYPE html>
<html lang="pt-BR">
<head>
    <meta charset="utf-8">
    <title>{{ $title }}</title>
</head>
<body style="margin: 0; padding: 24px; background: #f9fafb; font-family: Arial, Helvetica, sans-serif; color: #1f2937; line-height: 1.5;">
    <div style="max-width: 560px; margin: 0 auto; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 8px; padding: 24px;">
        <p style="margin: 0 0 8px; font-size: 12px; letter-spacing: .08em; text-transform: uppercase; color: #6b7280;">
            {{ $typeLabel }}
        </p>
        <h1 style="margin: 0 0 12px; font-size: 20px; color: #111827;">{{ $title }}</h1>
        @if ($body)
            <p style="margin: 0 0 16px;">{{ $body }}</p>
        @endif
        <p style="margin: 0 0 24px;">
            <a href="{{ $url }}" style="display: inline-block; padding: 10px 16px; background: #0b3d91; color: #ffffff; border-radius: 6px; text-decoration: none;">
                Abrir o rastreamento
            </a>
        </p>
        <p style="margin: 0; font-size: 12px; color: #6b7280;">
            Você recebe este e-mail porque a empresa configurou alertas no InterlinkedLog.
        </p>
    </div>
</body>
</html>
