/**
 * Baixa um arquivo autenticado da API (o cookie de sessão vai junto) e
 * entrega ao navegador com o nome escolhido. Lança erro se a API recusar.
 */
export async function downloadFromApi(path: string, filename: string) {
  const res = await fetch(`/api/v1${path}`, { credentials: "include" });
  if (!res.ok) throw new Error(`Erro ${res.status}`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
