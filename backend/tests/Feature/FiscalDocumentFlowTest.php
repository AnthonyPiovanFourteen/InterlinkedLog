<?php

namespace Tests\Feature;

use App\Models\Contract;
use App\Models\FiscalDocument;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;

class FiscalDocumentFlowTest extends ApiTestCase
{
    private Contract $contract;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        $this->contract = Contract::where('company_id', $this->adminCompanyId)->firstOrFail();
    }

    private function key(int $seed = 1): string
    {
        return str_pad((string) $seed, 44, '0', STR_PAD_LEFT);
    }

    private function nfeXml(string $key, string $number = '123'): string
    {
        return <<<XML
<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">
  <NFe>
    <infNFe Id="NFe{$key}" versao="4.00">
      <ide>
        <cUF>35</cUF>
        <nNF>{$number}</nNF>
        <serie>1</serie>
        <dhEmi>2026-12-01T10:00:00-03:00</dhEmi>
      </ide>
      <emit><CNPJ>12345678000199</CNPJ><xNome>Emitente Teste</xNome></emit>
      <dest><CNPJ>98765432000188</CNPJ><xNome>Destino Teste</xNome></dest>
      <det nItem="1"><prod><cProd>1</cProd><xProd>Produto</xProd></prod></det>
      <total><ICMSTot><vNF>1000.00</vNF></ICMSTot></total>
      <transp><vol><pesoB>10.000</pesoB></vol></transp>
    </infNFe>
  </NFe>
  <protNFe><infProt><chNFe>{$key}</chNFe><cStat>100</cStat></infProt></protNFe>
</nfeProc>
XML;
    }

    private function cteXml(string $key, string $nfeKey): string
    {
        return <<<XML
<?xml version="1.0" encoding="UTF-8"?>
<cteProc xmlns="http://www.portalfiscal.inf.br/cte" versao="4.00">
  <CTe>
    <infCte Id="CTe{$key}" versao="4.00">
      <ide>
        <nCT>456</nCT>
        <serie>1</serie>
        <dhEmi>2026-12-02T10:00:00-03:00</dhEmi>
      </ide>
      <emit><CNPJ>12345678000199</CNPJ><xNome>Transportadora Teste</xNome></emit>
      <dest><CNPJ>98765432000188</CNPJ><xNome>Destino Teste</xNome></dest>
      <vPrest><vTPrest>500.00</vTPrest></vPrest>
      <infCTeNorm>
        <infCarga><pesoB>20.000</pesoB></infCarga>
        <infDoc><infNFe><chave>{$nfeKey}</chave></infNFe></infDoc>
      </infCTeNorm>
    </infCte>
  </CTe>
  <protCTe><infProt><chCTe>{$key}</chCTe><cStat>100</cStat></infProt></protCTe>
</cteProc>
XML;
    }

    private function upload(string $type, string $xml, ?string $contractId = null)
    {
        return $this->post('/api/v1/fiscal-documents', [
            'type' => $type,
            'file' => UploadedFile::fake()->createWithContent(strtolower($type).'.xml', $xml),
            'contract_id' => $contractId,
        ], $this->authHeaders());
    }

    public function test_upload_nfe_parses_lists_and_downloads(): void
    {
        $key = $this->key(1);
        $response = $this->upload('NFE', $this->nfeXml($key));

        $response->assertStatus(201)
            ->assertJsonPath('data.type', 'NFE')
            ->assertJsonPath('data.access_key', $key)
            ->assertJsonPath('data.series', '1')
            ->assertJsonPath('data.number', '123')
            ->assertJsonPath('data.status', 'AUTORIZADA')
            ->assertJsonPath('data.issuer_name', 'Emitente Teste')
            ->assertJsonPath('data.item_count', 1)
            ->assertJsonPath('data.has_xml', true);

        $data = $response->json('data');
        $this->assertEqualsWithDelta(1000, $data['total_value'], 0.01);
        $this->assertEqualsWithDelta(10, $data['weight'], 0.01);
        $this->assertStringStartsWith('2026-12-01', $data['issued_at']);

        $this->assertDatabaseHas('fiscal_documents', [
            'id' => $data['id'],
            'company_id' => $this->adminCompanyId,
            'type' => 'NFE',
            'access_key' => $key,
        ]);
        $this->assertCount(1, Storage::disk('local')->files('fiscal-documents/'.$this->adminCompanyId));

        $this->getJson('/api/v1/fiscal-documents?type=NFE', $this->authHeaders())
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $data['id']);

        $this->getJson('/api/v1/fiscal-documents?type=CTE', $this->authHeaders())
            ->assertOk()
            ->assertJsonCount(0, 'data');

        $this->getJson('/api/v1/fiscal-documents/'.$data['id'], $this->authHeaders())
            ->assertOk()
            ->assertJsonPath('data.access_key', $key);

        $this->get('/api/v1/fiscal-documents/'.$data['id'].'/xml', $this->authHeaders())
            ->assertOk()
            ->assertDownload('nfe.xml');
    }

    public function test_upload_cte_parses_linked_nfe_keys(): void
    {
        $nfeKey = $this->key(1);
        $cteKey = $this->key(2);

        $response = $this->upload('CTE', $this->cteXml($cteKey, $nfeKey));

        $response->assertStatus(201)
            ->assertJsonPath('data.type', 'CTE')
            ->assertJsonPath('data.access_key', $cteKey)
            ->assertJsonPath('data.number', '456')
            ->assertJsonPath('data.status', 'AUTORIZADA')
            ->assertJsonPath('data.nfe_keys.0', $nfeKey)
            ->assertJsonPath('data.item_count', 1);

        $this->assertEqualsWithDelta(500, $response->json('data.total_value'), 0.01);
        $this->assertEqualsWithDelta(20, $response->json('data.weight'), 0.01);
    }

    public function test_link_document_to_contract(): void
    {
        $document = $this->upload('NFE', $this->nfeXml($this->key(1)))->json('data');

        $this->patchJson(
            '/api/v1/fiscal-documents/'.$document['id'].'/contract',
            ['contract_id' => $this->contract->id],
            $this->authHeaders(),
        )->assertOk()
            ->assertJsonPath('data.contract_id', $this->contract->id);

        $this->assertDatabaseHas('fiscal_documents', [
            'id' => $document['id'],
            'contract_id' => $this->contract->id,
        ]);
    }

    public function test_duplicate_document_is_rejected(): void
    {
        $xml = $this->nfeXml($this->key(1));

        $this->upload('NFE', $xml)->assertStatus(201);
        $this->upload('NFE', $xml)->assertStatus(422)
            ->assertJsonPath('message', 'Este documento já foi importado');

        $this->assertSame(1, FiscalDocument::where('company_id', $this->adminCompanyId)->count());
    }

    public function test_invalid_xml_is_rejected_and_file_is_removed(): void
    {
        $this->upload('NFE', '<foo/>')->assertStatus(422);
        $this->assertCount(0, Storage::disk('local')->files('fiscal-documents/'.$this->adminCompanyId));
    }

    public function test_tenant_cannot_see_another_tenant_document(): void
    {
        $document = $this->upload('NFE', $this->nfeXml($this->key(1)))->json('data');
        $tenantB = $this->createTenant('fiscal-b@interlinked.io');

        $this->getJson('/api/v1/fiscal-documents', $this->authHeaders($tenantB['token']))
            ->assertOk()
            ->assertJsonCount(0, 'data');

        $this->getJson('/api/v1/fiscal-documents/'.$document['id'], $this->authHeaders($tenantB['token']))
            ->assertStatus(404);
    }

    public function test_non_admin_can_read_but_not_upload(): void
    {
        $user = $this->createTenantUser('fiscal-user@interlinked.io');

        $this->getJson('/api/v1/fiscal-documents', $this->authHeaders($user['token']))
            ->assertOk();

        $this->post('/api/v1/fiscal-documents', [
            'type' => 'NFE',
            'file' => UploadedFile::fake()->createWithContent('nfe.xml', $this->nfeXml($this->key(1))),
        ], $this->authHeaders($user['token']))->assertStatus(403);
    }
}
