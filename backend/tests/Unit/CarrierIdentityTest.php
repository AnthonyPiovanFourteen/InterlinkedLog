<?php

namespace Tests\Unit;

use App\Domain\Entities\Carrier;
use App\Domain\Entities\Cnpj;
use PHPUnit\Framework\TestCase;

class CarrierIdentityTest extends TestCase
{
    public function test_numeric_cnpj_check_digits(): void
    {
        $this->assertTrue(Cnpj::isValid('11.222.333/0001-81'));
        $this->assertTrue(Cnpj::isValid('11222333000181'));
        $this->assertFalse(Cnpj::isValid('11.222.333/0001-82'));
        $this->assertFalse(Cnpj::isValid('11.111.111/1111-11'), 'Todos iguais passa no módulo 11, mas não é CNPJ');
        $this->assertFalse(Cnpj::isValid('1122233300018'));
    }

    public function test_alphanumeric_cnpj_from_receita_example(): void
    {
        // Exemplo publicado pela Receita Federal para o CNPJ alfanumérico.
        $this->assertTrue(Cnpj::isValid('12.ABC.345/01DE-35'));
        $this->assertTrue(Cnpj::isValid('12abc34501de35'));
        $this->assertFalse(Cnpj::isValid('12.ABC.345/01DE-36'));
        // Os dígitos verificadores continuam numéricos.
        $this->assertFalse(Cnpj::isValid('12.ABC.345/01DE-3A'));
    }

    public function test_format_is_canonical(): void
    {
        $this->assertSame('11.222.333/0001-81', Cnpj::format('11222333000181'));
        $this->assertSame('11.222.333/0001-81', Cnpj::format(' 11.222.333/0001-81 '));
        $this->assertSame('12.ABC.345/01DE-35', Cnpj::format('12abc34501de35'));
        $this->assertSame('', Cnpj::format(''));
    }

    public function test_name_key_ignores_case_accent_punctuation_and_company_suffix(): void
    {
        $this->assertSame('braspress', Carrier::nameKey('BRASPRESS'));
        $this->assertSame('braspress', Carrier::nameKey('Braspress Ltda.'));
        $this->assertSame('expresso sao miguel', Carrier::nameKey('Expresso São Miguel S/A'));
        $this->assertSame('tnt mercurio', Carrier::nameKey('TNT Mercúrio'));
        $this->assertSame('lima e filhos', Carrier::nameKey('Lima & Filhos EIRELI'));
        $this->assertNotSame(Carrier::nameKey('Rodonaves'), Carrier::nameKey('RTE Rodonaves'));
    }
}
