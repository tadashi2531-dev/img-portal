import { parseDecimal, parseYen } from "./money.ts";

export type AreaRow = { key: string; part: string; perPiece: string; count: string };
export type MaterialRow = {
  key: string;
  name: string;
  process: string;
  pack: string;
  price: string;
  weight: string;
  coverage: string;
  coats: string;
};
export type ExtraRow = { key: string; label: string; amount: string };

export type CostSheet = {
  areas: AreaRow[];
  materials: MaterialRow[];
  laborUnit: string;
  laborCoats: string;
  dayRate: string;
  extras: ExtraRow[];
  notesRed: boolean;
};

export type MaterialMath = {
  unitPerSqm: number;
  extendedArea: number;
  areaCost: number;
  kgNeeded: number;
  sets: number;
  setCost: number;
};

export type CostMath = {
  totalArea: number;
  areaRows: { area: number }[];
  materials: MaterialMath[];
  materialAreaCost: number;
  materialSetCost: number;
  laborTotal: number;
  laborDays: number;
  extraTotal: number;
  costArea: number;
  costSets: number;
};

function key(): string {
  return crypto.randomUUID();
}

export function defaultCostSheet(): CostSheet {
  return {
    areas: [{ key: key(), part: "外壁", perPiece: "1", count: "0" }],
    materials: [
      { key: key(), name: "MP-1000", process: "下塗", pack: "34kg", price: "230000", weight: "34", coverage: "11", coats: "1" },
      { key: key(), name: "MP-2000", process: "中塗", pack: "15kg", price: "150000", weight: "15", coverage: "13", coats: "1" },
      { key: key(), name: "カンペ1液MレタンHG", process: "上塗", pack: "15kg", price: "14729", weight: "15", coverage: "7.69", coats: "2" },
    ],
    laborUnit: "800",
    laborCoats: "4",
    dayRate: "35000",
    extras: [
      { key: key(), label: "角鋼内部防錆", amount: "0" },
      { key: key(), label: "タッチアップ", amount: "0" },
      { key: key(), label: "諸経費（施工前）", amount: "0" },
      { key: key(), label: "諸経費（施工後）", amount: "0" },
    ],
    notesRed: false,
  };
}

function num(value: string): number {
  return parseDecimal(value) ?? 0;
}

export function materialMath(row: MaterialRow, totalArea: number): MaterialMath {
  const price = num(row.price);
  const weight = num(row.weight);
  const coverage = num(row.coverage);
  const coats = num(row.coats);
  const perSetArea = weight * coverage;
  const unitPerSqm = perSetArea > 0 ? price / perSetArea : 0;
  const extendedArea = totalArea * coats;
  const areaCost = unitPerSqm * extendedArea;
  const kgNeeded = coverage > 0 ? extendedArea / coverage : 0;
  const sets = weight > 0 ? Math.ceil(kgNeeded / weight - 1e-9) : 0;
  return { unitPerSqm, extendedArea, areaCost, kgNeeded, sets, setCost: sets * price };
}

export function costMath(sheet: CostSheet): CostMath {
  const areaRows = sheet.areas.map((row) => ({ area: num(row.perPiece) * num(row.count) }));
  const totalArea = areaRows.reduce((sum, row) => sum + row.area, 0);
  const materials = sheet.materials.map((row) => materialMath(row, totalArea));
  const materialAreaCost = materials.reduce((sum, row) => sum + row.areaCost, 0);
  const materialSetCost = materials.reduce((sum, row) => sum + row.setCost, 0);
  const laborUnit = num(sheet.laborUnit);
  const laborCoats = num(sheet.laborCoats);
  const dayRate = num(sheet.dayRate) || 35000;
  const laborTotal = totalArea * laborUnit * laborCoats;
  const extraTotal = sheet.extras.reduce((sum, row) => sum + (parseYen(row.amount) ?? 0), 0);
  return {
    totalArea,
    areaRows,
    materials,
    materialAreaCost,
    materialSetCost,
    laborTotal,
    laborDays: dayRate === 0 ? 0 : laborTotal / dayRate,
    extraTotal,
    costArea: materialAreaCost + laborTotal + extraTotal,
    costSets: materialSetCost + laborTotal + extraTotal,
  };
}

export function sellingUnitPrice(materialPerSqm: number, laborUnit: number, laborCoats: number): number {
  return Math.ceil((materialPerSqm + laborUnit * laborCoats) / 10) * 10;
}

export function parseCostSheet(value: unknown): CostSheet {
  const base = defaultCostSheet();
  if (!value || typeof value !== "object") return base;
  const row = value as Record<string, unknown>;
  const areas = Array.isArray(row.areas)
    ? row.areas.map((item) => {
        const cell = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
        return {
          key: typeof cell.key === "string" ? cell.key : key(),
          part: typeof cell.part === "string" ? cell.part : "",
          perPiece: typeof cell.perPiece === "string" ? cell.perPiece : "0",
          count: typeof cell.count === "string" ? cell.count : "0",
        };
      })
    : base.areas;
  const materials = Array.isArray(row.materials)
    ? row.materials.map((item) => {
        const cell = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
        return {
          key: typeof cell.key === "string" ? cell.key : key(),
          name: typeof cell.name === "string" ? cell.name : "",
          process: typeof cell.process === "string" ? cell.process : "",
          pack: typeof cell.pack === "string" ? cell.pack : "",
          price: typeof cell.price === "string" ? cell.price : "0",
          weight: typeof cell.weight === "string" ? cell.weight : "0",
          coverage: typeof cell.coverage === "string" ? cell.coverage : "0",
          coats: typeof cell.coats === "string" ? cell.coats : "1",
        };
      })
    : base.materials;
  const extras = Array.isArray(row.extras)
    ? row.extras.map((item) => {
        const cell = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
        return {
          key: typeof cell.key === "string" ? cell.key : key(),
          label: typeof cell.label === "string" ? cell.label : "",
          amount: typeof cell.amount === "string" ? cell.amount : "0",
        };
      })
    : base.extras;
  return {
    areas: areas.length > 0 ? areas : base.areas,
    materials: materials.length > 0 ? materials : base.materials,
    laborUnit: typeof row.laborUnit === "string" ? row.laborUnit : base.laborUnit,
    laborCoats: typeof row.laborCoats === "string" ? row.laborCoats : base.laborCoats,
    dayRate: typeof row.dayRate === "string" ? row.dayRate : base.dayRate,
    extras: extras.length > 0 ? extras : base.extras,
    notesRed: row.notesRed === true,
  };
}
