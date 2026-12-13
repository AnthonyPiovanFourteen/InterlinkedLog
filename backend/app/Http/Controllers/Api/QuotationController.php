<?php

namespace App\Http\Controllers\Api;

use App\Application\UseCases\Quotation\CreateQuotationUseCase;
use App\Domain\Entities\Quotation;
use App\Domain\Entities\QuotationItem;
use App\Domain\Exceptions\CepLookupUnavailableException;
use App\Domain\Exceptions\CepNotFoundException;
use App\Domain\Repositories\QuotationGatewayAttemptRepository;
use App\Domain\Repositories\QuotationRepository;
use App\Domain\Services\FreightBenchmarkService;
use App\Domain\Services\QuotationEngineService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\Validator;

class QuotationController extends Controller
{
    public function __construct(
        private QuotationRepository $repository,
        private QuotationEngineService $engine,
        private QuotationGatewayAttemptRepository $attemptRepository,
        private FreightBenchmarkService $benchmark,
        private CreateQuotationUseCase $createQuotation,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $companyId = $request->attributes->get('company_id');
        $filters = [];

        // Filtro que não é texto (?search[]=x) derrubava a busca com erro 500.
        $request->validate([
            'status' => 'sometimes|nullable|string|max:20',
            'search' => 'sometimes|nullable|string|max:255',
        ]);
        if ($request->has('status')) {
            $filters['status'] = $request->input('status');
        }
        if ($request->has('search')) {
            $filters['search'] = $request->input('search');
        }

        $quotations = $this->repository->findByCompany($companyId, $filters);

        $data = array_map(fn (Quotation $q) => [
            'id' => $q->id,
            'quote_number' => $q->quoteNumber,
            'nf_number' => $q->nfNumber,
            'destination_city' => $q->destinationCity,
            'destination_state' => $q->destinationState,
            'collection_date' => $q->collectionDate,
            'modal' => $q->modal,
            'weight' => $q->weight,
            'volume' => $q->volume,
            'billable_weight' => $q->billableWeightValue(),
            'cargo_value' => $q->cargoValue,
            'status' => $q->status,
            'results_count' => count($q->results),
            'best_value' => ! empty($q->results) ? collect($q->results)->min('final_value') : null,
            'valid_until' => $q->validUntil,
            'created_at' => $q->createdAt,
        ], $quotations);

        return response()->json(['data' => $data]);
    }

    public function store(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'nf_number' => 'required|string|max:20',
            'sender_cnpj' => 'required|string|max:18',
            'receiver_cnpj' => 'required|string|max:18',
            'origin_cep' => 'required|string|max:9',
            'destination_cep' => 'required|string|max:9',
            'collection_date' => 'nullable|date',
            'modal' => 'nullable|in:rod,aer,flu,fer',
            'operation_type' => 'nullable|in:remessa,recebimento,transferencia,outros,cotacao,ecommerce',
            'freight_condition' => 'nullable|in:CIF,FOB',
            'origin_street' => 'nullable|string|max:255',
            'origin_number' => 'nullable|string|max:20',
            'origin_complement' => 'nullable|string|max:255',
            'origin_district' => 'nullable|string|max:255',
            'destination_street' => 'nullable|string|max:255',
            'destination_number' => 'nullable|string|max:20',
            'destination_complement' => 'nullable|string|max:255',
            'destination_district' => 'nullable|string|max:255',
            'weight' => 'required_without:items|nullable|numeric|min:0.1|max:'.Quotation::MAX_WEIGHT,
            'boxes' => 'required_without:items|nullable|integer|min:1|max:'.Quotation::MAX_BOXES,
            'volume' => 'required_without:items|nullable|numeric|min:0.001|max:'.Quotation::MAX_VOLUME,
            'cargo_value' => 'required_without:items|nullable|numeric|min:0|max:'.Quotation::MAX_MONEY,
            'items' => 'nullable|array|min:1|max:100',
            'items.*.description' => 'required_with:items|string|max:255',
            'items.*.product_code' => 'nullable|string|max:100',
            'items.*.product_class' => 'nullable|string|max:100',
            'items.*.quantity' => 'required_with:items|numeric|min:0.001|max:'.Quotation::MAX_BOXES,
            'items.*.unit_value' => 'required_with:items|numeric|min:0|max:'.Quotation::MAX_MONEY,
            'items.*.weight' => 'required_with:items|numeric|min:0|max:'.Quotation::MAX_WEIGHT,
            'items.*.volume' => 'nullable|numeric|min:0|max:'.Quotation::MAX_VOLUME,
            'items.*.width' => 'nullable|numeric|min:0|max:9999.999',
            'items.*.height' => 'nullable|numeric|min:0|max:9999.999',
            'items.*.depth' => 'nullable|numeric|min:0|max:9999.999',
            'items.*.notes' => 'nullable|string|max:1000',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        $companyId = $request->attributes->get('company_id');
        $userId = $request->attributes->get('user_id');

        try {
            $quotation = $this->createQuotation->execute($companyId, $userId, $request->all());
        } catch (CepNotFoundException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        } catch (CepLookupUnavailableException $e) {
            return response()->json(['message' => $e->getMessage()], 503);
        }

        return response()->json([
            'data' => [
                ...$this->quotationData($quotation),
                'results' => $quotation->results,
            ],
        ], 201);
    }

    public function show(Request $request, string $id): JsonResponse
    {
        $companyId = $request->attributes->get('company_id');
        $quotation = $this->repository->findById($id);

        if (! $quotation || $quotation->companyId !== $companyId) {
            return response()->json(['message' => 'Cotação não encontrada'], 404);
        }

        return response()->json([
            'data' => [
                ...$this->quotationData($quotation),
                // Reordenado a cada leitura: resultados de API chegam depois
                // dos de tabela, então o "melhor" só é definitivo quando não
                // há mais transportadora pendente.
                'results' => $this->engine->rankResults($quotation->results),
                'carriers' => $this->progress($quotation->id),
                // Referência do que a empresa pagou em rota parecida.
                'benchmark' => $this->benchmark->forQuotation($quotation),
            ],
        ]);
    }

    /** @return array<string, mixed> */
    private function quotationData(Quotation $q): array
    {
        return [
            'id' => $q->id,
            'quote_number' => $q->quoteNumber,
            'nf_number' => $q->nfNumber,
            'sender_cnpj' => $q->senderCnpj,
            'receiver_cnpj' => $q->receiverCnpj,
            'origin_cep' => $q->originCep,
            'destination_cep' => $q->destinationCep,
            'origin_city' => $q->originCity,
            'destination_city' => $q->destinationCity,
            'destination_state' => $q->destinationState,
            'collection_date' => $q->collectionDate,
            'modal' => $q->modal,
            'operation_type' => $q->operationType,
            'freight_condition' => $q->freightCondition,
            'origin_street' => $q->originStreet,
            'origin_number' => $q->originNumber,
            'origin_complement' => $q->originComplement,
            'origin_district' => $q->originDistrict,
            'destination_street' => $q->destinationStreet,
            'destination_number' => $q->destinationNumber,
            'destination_complement' => $q->destinationComplement,
            'destination_district' => $q->destinationDistrict,
            'weight' => $q->weight,
            'boxes' => $q->boxes,
            'volume' => $q->volume,
            'cargo_value' => $q->cargoValue,
            'cubage_factor' => $q->cubageFactor,
            'cubage_weight' => $q->cubageWeight,
            'billable_weight' => $q->billableWeightValue(),
            'status' => $q->status,
            'valid_until' => $q->validUntil,
            'items' => array_map(fn (QuotationItem $item) => [
                'id' => $item->id,
                'description' => $item->description,
                'product_code' => $item->productCode,
                'product_class' => $item->productClass,
                'quantity' => $item->quantity,
                'unit_value' => $item->unitValue,
                'weight' => $item->weight,
                'volume' => $item->volume,
                'width' => $item->width,
                'height' => $item->height,
                'depth' => $item->depth,
                'cubage_weight' => $item->cubageWeight,
                'notes' => $item->notes,
            ], $q->items),
            'created_at' => $q->createdAt,
            'updated_at' => $q->updatedAt,
        ];
    }

    /** Estado de cada transportadora consultada por API, para a tela acompanhar. */
    private function progress(string $quotationId): array
    {
        $attempts = $this->attemptRepository->findByQuotation($quotationId);

        return [
            'pending' => array_values(array_map(
                fn ($a) => $a->gateway,
                array_filter($attempts, fn ($a) => $a->isPending())
            )),
            'attempts' => array_map(fn ($a) => [
                'gateway' => $a->gateway,
                'status' => $a->status,
                'message' => $a->message,
            ], $attempts),
        ];
    }

    public function cancel(Request $request, string $id): JsonResponse
    {
        $companyId = $request->attributes->get('company_id');
        $quotation = $this->repository->findById($id);

        if (! $quotation || $quotation->companyId !== $companyId) {
            return response()->json(['message' => 'Cotação não encontrada'], 404);
        }

        if (! in_array($quotation->status, [Quotation::STATUS_VALID, Quotation::STATUS_DRAFT])) {
            return response()->json(['message' => 'Cotação não pode ser cancelada'], 422);
        }

        $updated = $quotation->withStatus(
            Quotation::STATUS_CANCELLED,
            now()->toIso8601String(),
        );

        $this->repository->save($updated);

        return response()->json(['message' => 'Cotação cancelada']);
    }

    public function parseXml(Request $request): JsonResponse
    {
        $file = $request->file('xml');
        if (! $file || ! $file->isValid()) {
            return response()->json(['message' => 'Arquivo XML inválido'], 422);
        }

        $xml = simplexml_load_file($file->getPathname());
        if (! $xml) {
            return response()->json(['message' => 'XML malformado'], 422);
        }

        $ns = $xml->getNamespaces(true);
        $nfe = $xml->NFe ?? $xml->children($ns[''] ?? '')->NFe ?? null;
        if (! $nfe || ! $nfe->count()) {
            return response()->json(['message' => 'XML não é uma NF-e válida'], 422);
        }
        $infNFe = $nfe->infNFe ?? $nfe->children($ns[''] ?? '')->infNFe ?? null;
        if (! $infNFe || ! $infNFe->count()) {
            return response()->json(['message' => 'NF-e sem infNFe'], 422);
        }

        $extract = function (string $path) use ($infNFe) {
            $parts = explode('/', $path);
            $node = $infNFe;
            foreach ($parts as $part) {
                $node = $node->{$part} ?? null;
                if (! $node) {
                    return null;
                }
            }

            return (string) $node;
        };

        $boxes = (int) ($extract('transp/vol/qVol') ?: 1);
        $weight = (float) ($extract('transp/vol/pesoB') ?: 0);
        $volume = $weight > 0 ? round($weight / 300, 3) : 0.001;

        return response()->json([
            'data' => [
                'nf_number' => $extract('ide/nNF') ?: '',
                'sender_cnpj' => $extract('emit/CNPJ') ?: '',
                'receiver_cnpj' => $extract('dest/CNPJ') ?: '',
                'origin_cep' => $extract('emit/enderEmit/CEP') ?: '',
                'destination_cep' => $extract('dest/enderDest/CEP') ?: '',
                'origin_street' => $extract('emit/enderEmit/xLgr') ?: '',
                'origin_number' => $extract('emit/enderEmit/nro') ?: '',
                'origin_complement' => $extract('emit/enderEmit/xCpl') ?: '',
                'origin_district' => $extract('emit/enderEmit/xBairro') ?: '',
                'destination_street' => $extract('dest/enderDest/xLgr') ?: '',
                'destination_number' => $extract('dest/enderDest/nro') ?: '',
                'destination_complement' => $extract('dest/enderDest/xCpl') ?: '',
                'destination_district' => $extract('dest/enderDest/xBairro') ?: '',
                'weight' => $weight,
                'boxes' => $boxes,
                'volume' => $volume,
                'cargo_value' => (float) ($extract('total/ICMSTot/vProd') ?: 0),
            ],
        ]);
    }

    /**
     * Um job por gateway com credencial ativa, e um registro 'pendente' criado
     * de imediato — assim a tela sabe quem ainda está por vir, em vez de
     * mostrar uma lista que cresce sem explicação.
     */
}
