export interface QuotationItemInput {
  quantity: number;
  unitValue: number;
  weight: number;
  volume?: number;
  width?: number;
  height?: number;
  depth?: number;
}

export interface QuotationTotals {
  weight: number;
  boxes: number;
  volume: number;
  cargoValue: number;
  cubageWeight: number;
  billableWeight: number;
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function computeQuotationTotals(
  items: QuotationItemInput[],
  cubageFactor = 300,
): QuotationTotals {
  let weight = 0;
  let volume = 0;
  let cargoValue = 0;
  let boxes = 0;

  for (const item of items) {
    const dimensionsVolume =
      item.width && item.height && item.depth ? item.width * item.height * item.depth : 0;
    const unitVolume = item.volume && item.volume > 0 ? item.volume : dimensionsVolume;

    weight += item.quantity * item.weight;
    volume += item.quantity * unitVolume;
    cargoValue += item.quantity * item.unitValue;
    boxes += Math.ceil(item.quantity);
  }

  const cubageWeight = volume * cubageFactor;

  return {
    weight: round(weight, 2),
    boxes,
    volume: round(volume, 3),
    cargoValue: round(cargoValue, 2),
    cubageWeight: round(cubageWeight, 2),
    billableWeight: round(Math.max(weight, cubageWeight), 2),
  };
}
