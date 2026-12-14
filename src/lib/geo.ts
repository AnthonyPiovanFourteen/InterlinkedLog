/**
 * Coordenadas [longitude, latitude] das cidades mais usadas nas rotas.
 * Cidade desconhecida cai num ponto estável dentro do Brasil, para o mapa
 * nunca quebrar — a posição é aproximada, não real.
 */

export const cityCoords: Record<string, [number, number]> = {
  "São Paulo": [-46.63, -23.55],
  "São Paulo/SP": [-46.63, -23.55],
  Marília: [-49.94, -22.21],
  "Marília/SP": [-49.94, -22.21],
  Londrina: [-51.16, -23.31],
  "Londrina/PR": [-51.16, -23.31],
  Curitiba: [-49.27, -25.42],
  "Curitiba/PR": [-49.27, -25.42],
  Campinas: [-47.06, -22.9],
  "Campinas/SP": [-47.06, -22.9],
  Bauru: [-49.06, -22.31],
  "Bauru/SP": [-49.06, -22.31],
  "Presidente Prudente": [-51.38, -22.12],
  "Presidente Prudente/SP": [-51.38, -22.12],
  "Ribeirão Preto": [-47.81, -21.17],
  "Ribeirão Preto/SP": [-47.81, -21.17],
  "São José do Rio Preto": [-49.37, -20.81],
  Maringá: [-51.93, -23.42],
  "Maringá/PR": [-51.93, -23.42],
  Uberlândia: [-48.27, -18.91],
  "Uberlândia/MG": [-48.27, -18.91],
  Goiânia: [-49.26, -16.68],
  "Goiânia/GO": [-49.26, -16.68],
  "Campo Grande": [-54.64, -20.44],
  "Campo Grande/MS": [-54.64, -20.44],
  "Belo Horizonte": [-43.93, -19.91],
  "Belo Horizonte/MG": [-43.93, -19.91],
  "Rio de Janeiro": [-43.2, -22.9],
  "Rio de Janeiro/RJ": [-43.2, -22.9],
  "Porto Alegre": [-51.22, -30.03],
  "Porto Alegre/RS": [-51.22, -30.03],
  Florianópolis: [-48.54, -27.59],
  "Florianópolis/SC": [-48.54, -27.59],
  Salvador: [-38.5, -12.97],
  "Salvador/BA": [-38.5, -12.97],
  Brasília: [-47.88, -15.79],
  "Brasília/DF": [-47.88, -15.79],
  Santos: [-46.33, -23.95],
  "Santos/SP": [-46.33, -23.95],
  Uberaba: [-47.93, -19.75],
  "Uberaba/MG": [-47.93, -19.75],
};

export function getCoords(city: string): [number, number] {
  if (cityCoords[city]) return cityCoords[city];
  const hash = city.split("").reduce((acc, c) => acc + c.charCodeAt(0), 0);
  return [-52 + (hash % 16) - 8, -18 + ((hash * 7) % 16) - 8];
}
