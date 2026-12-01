<?php

namespace App\Infrastructure\Persistence;

use App\Domain\Entities\Carrier;
use App\Domain\Entities\CarrierStatus;
use App\Domain\Entities\Cnpj;
use Illuminate\Database\Connection;
use Illuminate\Support\Facades\DB;
use RuntimeException;

/**
 * Unifica o cadastro de transportadoras: uma linha por empresa.
 *
 * Identidade:
 * - mesma raiz de CNPJ (8 primeiros caracteres) é a mesma transportadora —
 *   matriz e filiais não viram cadastros separados;
 * - sem CNPJ, vale o nome normalizado (Carrier::nameKey). Um cadastro sem CNPJ
 *   se junta a um com CNPJ de mesmo nome quando só existe uma raiz com esse
 *   nome; havendo homônimos com CNPJs diferentes, não há como saber qual é.
 *
 * Na fusão o cadastro mais completo (com CNPJ, depois o mais antigo) fica, os
 * campos vazios dele são preenchidos pelos outros, e tabelas de frete,
 * resultados de cotação, contratos e credenciais passam a apontar para ele.
 *
 * Usado pela migration do cadastro único e pelo db:import-mysql.
 */
class CarrierRegistryConsolidator
{
    private Connection $db;

    /** @var string[] cadastros cujo CNPJ antigo era inválido */
    private array $invalidCnpjs = [];

    public function __construct(?string $connection = null)
    {
        $this->db = DB::connection($connection);
    }

    /**
     * @return array{merged:int, credentials_dropped:int, groups: array<int,array{kept:string, removed:array<int,string>}>, invalid_cnpjs: string[]}
     */
    public function run(): array
    {
        $this->invalidCnpjs = [];
        $this->normalize();

        $report = ['merged' => 0, 'credentials_dropped' => 0, 'groups' => [], 'invalid_cnpjs' => $this->invalidCnpjs];

        foreach ($this->duplicateGroups() as $group) {
            $survivor = array_shift($group);
            $report['credentials_dropped'] += $this->merge($survivor, $group);
            $report['merged'] += count($group);
            $report['groups'][] = [
                'kept' => $survivor->name,
                'removed' => array_map(fn ($c) => $c->name, $group),
            ];
        }

        return $report;
    }

    /** Índices que garantem o cadastro único no banco (PostgreSQL e SQLite). */
    public function addConstraints(): void
    {
        if (! in_array($this->db->getDriverName(), ['pgsql', 'sqlite'], true)) {
            return;
        }

        // A máscara é canônica (o model formata ao salvar): os 10 primeiros
        // caracteres de "XX.XXX.XXX/XXXX-DV" são a raiz.
        $this->db->statement(
            "CREATE UNIQUE INDEX carriers_cnpj_root_unique ON carriers (substr(cnpj, 1, 10)) WHERE cnpj <> ''"
        );
        $this->db->statement(
            "CREATE UNIQUE INDEX carriers_name_key_without_cnpj_unique ON carriers (name_key) WHERE cnpj = ''"
        );
    }

    public function dropConstraints(): void
    {
        if (! in_array($this->db->getDriverName(), ['pgsql', 'sqlite'], true)) {
            return;
        }

        $this->db->statement('DROP INDEX IF EXISTS carriers_cnpj_root_unique');
        $this->db->statement('DROP INDEX IF EXISTS carriers_name_key_without_cnpj_unique');
    }

    /**
     * Chave do nome e máscara do CNPJ. CNPJ inválido ("N/A", zeros, dígito
     * verificador errado — o backend antigo aceitava qualquer texto) sai da
     * identidade e fica em legacy_cnpj: dois cadastros com o mesmo CNPJ de
     * mentira são empresas diferentes, não duplicatas.
     */
    private function normalize(): void
    {
        foreach ($this->db->table('carriers')->get(['id', 'name', 'cnpj']) as $row) {
            $cnpj = trim((string) $row->cnpj);
            $valid = $cnpj !== '' && Cnpj::isValid($cnpj);

            $this->db->table('carriers')->where('id', $row->id)->update(array_filter([
                'name_key' => Carrier::nameKey($row->name),
                'cnpj' => $valid ? Cnpj::format($cnpj) : '',
                'legacy_cnpj' => $cnpj !== '' && ! $valid ? mb_substr($cnpj, 0, 30) : null,
            ], fn ($v) => $v !== null));
            if ($cnpj !== '' && ! $valid) {
                $this->invalidCnpjs[] = "{$row->name} ({$cnpj})";
            }
        }
    }

    /** @return array<int,array<int,object>> cada grupo começa pelo cadastro que fica */
    private function duplicateGroups(): array
    {
        $rows = $this->db->table('carriers')
            ->orderBy('created_at')
            ->orderBy('id')
            ->get()
            ->all();

        $parent = [];
        foreach ($rows as $row) {
            $parent[$row->id] = $row->id;
        }
        $find = function (string $id) use (&$parent, &$find): string {
            return $parent[$id] === $id ? $id : $parent[$id] = $find($parent[$id]);
        };
        $union = function (string $a, string $b) use (&$parent, $find): void {
            $parent[$find($b)] = $find($a);
        };

        $byRoot = [];
        $rootsByName = [];
        $withoutCnpj = [];
        foreach ($rows as $row) {
            $root = $this->root($row->cnpj);
            if ($root === null) {
                $withoutCnpj[$row->name_key][] = $row->id;

                continue;
            }
            if (isset($byRoot[$root])) {
                $union($byRoot[$root], $row->id);
            } else {
                $byRoot[$root] = $row->id;
            }
            $rootsByName[$row->name_key][$root] = $byRoot[$root];
        }

        foreach ($withoutCnpj as $nameKey => $ids) {
            foreach (array_slice($ids, 1) as $id) {
                $union($ids[0], $id);
            }
            $roots = $rootsByName[$nameKey] ?? [];
            if (count($roots) === 1) {
                $union(reset($roots), $ids[0]);
            }
        }

        $groups = [];
        foreach ($rows as $row) {
            $groups[$find($row->id)][] = $row;
        }

        return array_values(array_map(
            fn ($group) => $this->survivorFirst($group),
            array_filter($groups, fn ($group) => count($group) > 1)
        ));
    }

    /** Com CNPJ antes de sem CNPJ; empate fica com o mais antigo (ordem de chegada). */
    private function survivorFirst(array $group): array
    {
        usort($group, fn ($a, $b) => ($a->cnpj === '') <=> ($b->cnpj === ''));

        return $group;
    }

    /** @param  array<int,object>  $duplicates */
    private function merge(object $survivor, array $duplicates): int
    {
        $ids = array_map(fn ($c) => $c->id, $duplicates);

        // Tabela de frete é única por (transportadora, empresa, início de
        // vigência). Duas do mesmo grupo — do cadastro que fica ou de duas
        // duplicatas entre si — com a mesma empresa e vigência colidiriam.
        $conflicts = $this->db->table('freight_tables')
            ->whereIn('carrier_id', [$survivor->id, ...$ids])
            ->select('company_id', 'valid_from')
            ->groupBy('company_id', 'valid_from')
            ->havingRaw('count(*) > 1')
            ->get()
            ->flatMap(fn ($c) => $this->db->table('freight_tables')
                ->whereIn('carrier_id', [$survivor->id, ...$ids])
                ->where('company_id', $c->company_id)
                ->where('valid_from', $c->valid_from)
                ->pluck('name'))
            ->all();

        if ($conflicts) {
            throw new RuntimeException(sprintf(
                "Não dá para unificar '%s': a mesma empresa tem tabelas com a mesma vigência nos dois cadastros (%s). "
                .'Ajuste a data de início ou remova uma das tabelas e rode de novo.',
                $survivor->name,
                implode(', ', $conflicts),
            ));
        }

        // Credencial é uma por empresa e transportadora: se mais de um cadastro
        // do grupo tinha, fica uma só.
        $credentials = $this->db->table('carrier_credentials')
            ->whereIn('carrier_id', [$survivor->id, ...$ids])
            ->get(['id', 'company_id', 'carrier_id', 'active', 'updated_at'])
            ->all();
        // Ativa antes de inativa (apagar a ativa pararia a integração), depois
        // a do cadastro que fica, depois a mais recente.
        usort($credentials, fn ($a, $b) => [(bool) $b->active, $b->carrier_id === $survivor->id, (string) $b->updated_at]
            <=> [(bool) $a->active, $a->carrier_id === $survivor->id, (string) $a->updated_at]);
        $kept = [];
        $drop = [];
        foreach ($credentials as $credential) {
            if (isset($kept[$credential->company_id])) {
                $drop[] = $credential->id;
            } else {
                $kept[$credential->company_id] = true;
            }
        }
        $dropped = $drop === [] ? 0 : $this->db->table('carrier_credentials')->whereIn('id', $drop)->delete();

        foreach (['freight_tables', 'quotation_results', 'contracts', 'carrier_credentials'] as $table) {
            $this->db->table($table)->whereIn('carrier_id', $ids)->update(['carrier_id' => $survivor->id]);
        }

        $fill = [];
        foreach (['cnpj', 'legal_name', 'contact_name', 'contact_phone', 'contact_email'] as $field) {
            if (($survivor->{$field} ?? '') !== '' && $survivor->{$field} !== null) {
                continue;
            }
            foreach ($duplicates as $dup) {
                if (($dup->{$field} ?? '') !== '' && $dup->{$field} !== null) {
                    $fill[$field] = $dup->{$field};
                    break;
                }
            }
        }
        foreach ($duplicates as $dup) {
            if ($dup->status === CarrierStatus::ATIVA) {
                $fill['status'] = CarrierStatus::ATIVA;
            }
        }

        $this->db->table('carriers')->whereIn('id', $ids)->delete();
        if ($fill) {
            $this->db->table('carriers')->where('id', $survivor->id)->update($fill);
        }

        return $dropped;
    }

    private function root(?string $cnpj): ?string
    {
        return $cnpj && Cnpj::isValid($cnpj) ? substr(Cnpj::normalize($cnpj), 0, 8) : null;
    }
}
