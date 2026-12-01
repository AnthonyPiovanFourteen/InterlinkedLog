-- Roda so na primeira subida do volume (docker-entrypoint-initdb.d).
-- A suite PHPUnit usa um banco separado para nao apagar os dados da aplicacao.
CREATE DATABASE interlinkedlog_test;
