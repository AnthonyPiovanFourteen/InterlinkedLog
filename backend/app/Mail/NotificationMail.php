<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;

class NotificationMail extends Mailable
{
    use Queueable;

    public function __construct(
        public string $type,
        public string $title,
        public ?string $body = null,
        public ?string $contractId = null,
    ) {}

    public function envelope(): Envelope
    {
        return new Envelope(
            subject: '[InterlinkedLog] '.$this->title,
        );
    }

    public function content(): Content
    {
        return new Content(
            view: 'emails.notification',
            with: [
                'typeLabel' => $this->typeLabel(),
                'title' => $this->title,
                'body' => $this->body,
                'url' => rtrim((string) config('app.url'), '/').'/rastreamento',
            ],
        );
    }

    private function typeLabel(): string
    {
        return match ($this->type) {
            'RASTREIO' => 'Rastreio',
            'ENTREGA' => 'Entrega',
            'ATRASO' => 'Atraso',
            'POD' => 'Comprovante de entrega',
            default => 'Notificação',
        };
    }
}
