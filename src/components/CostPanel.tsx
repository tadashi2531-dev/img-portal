import { costMath, sellingUnitPrice, type CostSheet, type MaterialRow } from "../lib/estimateCost.ts";
import { formatSheetNumber } from "../lib/quoteMath.ts";

function yen(value: number): string {
  return Math.round(value).toLocaleString("ja-JP");
}

export function CostPanel({
  sheet,
  net,
  onChange,
  onSyncArea,
  onApplyPrice,
  onExcel,
}: {
  sheet: CostSheet;
  net: number;
  onChange: (next: CostSheet) => void;
  onSyncArea: () => void;
  onApplyPrice: (index: number) => void;
  onExcel: () => void;
}) {
  const math = costMath(sheet);
  const laborUnit = Number(sheet.laborUnit) || 0;
  const laborCoats = Number(sheet.laborCoats) || 0;
  function patch(partial: Partial<CostSheet>) {
    onChange({ ...sheet, ...partial });
  }
  function profit(cost: number) {
    return net - cost;
  }
  return (
    <section className="cost-panel no-print stack">
      <h2>原価計算（社内用・印刷範囲外）</h2>
      <p className="fine">黄色の欄が入力です。印刷とPDFには出しません。</p>
      <h3>施工面積（拾い出し）</h3>
      {sheet.areas.map((row, index) => (
        <div className="cost-grid" key={row.key}>
          <input aria-label="部材" value={row.part} onChange={(event) => patch({ areas: sheet.areas.map((item, itemIndex) => (itemIndex === index ? { ...item, part: event.target.value } : item)) })} />
          <input aria-label="1本あたり㎡" inputMode="decimal" value={row.perPiece} onChange={(event) => patch({ areas: sheet.areas.map((item, itemIndex) => (itemIndex === index ? { ...item, perPiece: event.target.value } : item)) })} />
          <input aria-label="本数" inputMode="decimal" value={row.count} onChange={(event) => patch({ areas: sheet.areas.map((item, itemIndex) => (itemIndex === index ? { ...item, count: event.target.value } : item)) })} />
          <strong>{math.areaRows[index]?.area.toLocaleString("ja-JP") ?? "0"}㎡</strong>
          <button className="btn danger" type="button" onClick={() => patch({ areas: sheet.areas.filter((item) => item.key !== row.key) })}>
            ×
          </button>
        </div>
      ))}
      <p>合計面積 {math.totalArea.toLocaleString("ja-JP")}㎡</p>
      <div className="row-actions">
        <button className="btn quiet" type="button" onClick={() => patch({ areas: [...sheet.areas, { key: crypto.randomUUID(), part: "", perPiece: "1", count: "0" }] })}>
          面積の行を追加
        </button>
        <button className="btn quiet" type="button" onClick={onSyncArea}>
          面積を塗装の明細へ反映
        </button>
      </div>
      <h3>材料代</h3>
      {sheet.materials.map((row, index) => {
        const item = math.materials[index];
        return (
          <div className="stack" key={row.key}>
            <MaterialInputs
              row={row}
              onChange={(next) => patch({ materials: sheet.materials.map((itemRow, itemIndex) => (itemIndex === index ? next : itemRow)) })}
              onRemove={() => patch({ materials: sheet.materials.filter((itemRow) => itemRow.key !== row.key) })}
            />
            {item ? (
              <p className="fine">
                1回塗り㎡単価 {yen(item.unitPerSqm)}円 ／ 延べ {item.extendedArea.toLocaleString("ja-JP")}㎡ ／ 面積ベース {yen(item.areaCost)}円 ／ 必要 {item.kgNeeded.toFixed(1)}kg ／ {item.sets}セット ／ セット数ベース {yen(item.setCost)}円
              </p>
            ) : null}
            <button className="btn quiet" type="button" onClick={() => onApplyPrice(index)}>
              売価 {yen(sellingUnitPrice(item?.unitPerSqm ?? 0, laborUnit, laborCoats))}円/㎡ を明細へ
            </button>
          </div>
        );
      })}
      <button
        className="btn quiet"
        type="button"
        onClick={() =>
          patch({
            materials: [...sheet.materials, { key: crypto.randomUUID(), name: "", process: "", pack: "", price: "0", weight: "0", coverage: "0", coats: "1" }],
          })
        }
      >
        材料を追加
      </button>
      <h3>手間（人工）</h3>
      <label className="field">
        <span>手間単価（円/㎡）</span>
        <input className="cost-input" inputMode="decimal" value={sheet.laborUnit} onChange={(event) => patch({ laborUnit: event.target.value })} />
      </label>
      <label className="field">
        <span>手間の回数</span>
        <input className="cost-input" inputMode="decimal" value={sheet.laborCoats} onChange={(event) => patch({ laborCoats: event.target.value })} />
      </label>
      <label className="field">
        <span>1人工単価（円）</span>
        <input className="cost-input" inputMode="decimal" value={sheet.dayRate} onChange={(event) => patch({ dayRate: event.target.value })} />
      </label>
      <p>
        手間合計 {yen(math.laborTotal)}円 ／ 人工数 {math.laborDays.toFixed(1)}
      </p>
      <h3>追加原価</h3>
      {sheet.extras.map((row, index) => (
        <div className="cost-grid" key={row.key}>
          <input aria-label="追加原価の名前" value={row.label} onChange={(event) => patch({ extras: sheet.extras.map((item, itemIndex) => (itemIndex === index ? { ...item, label: event.target.value } : item)) })} />
          <input className="cost-input" aria-label="追加原価の金額" inputMode="decimal" value={row.amount} onChange={(event) => patch({ extras: sheet.extras.map((item, itemIndex) => (itemIndex === index ? { ...item, amount: event.target.value } : item)) })} />
          <button className="btn danger" type="button" onClick={() => patch({ extras: sheet.extras.filter((item) => item.key !== row.key) })}>
            ×
          </button>
        </div>
      ))}
      <p>追加原価合計 {yen(math.extraTotal)}円</p>
      <button className="btn quiet" type="button" onClick={() => patch({ extras: [...sheet.extras, { key: crypto.randomUUID(), label: "", amount: "0" }] })}>
        追加原価を追加
      </button>
      <h3>原価・利益</h3>
      <ProfitTable title="面積ベース" material={math.materialAreaCost} labor={math.laborTotal} extra={math.extraTotal} cost={math.costArea} net={net} profit={profit(math.costArea)} />
      <ProfitTable title="セット数ベース" material={math.materialSetCost} labor={math.laborTotal} extra={math.extraTotal} cost={math.costSets} net={net} profit={profit(math.costSets)} />
      <label className="check-row">
        <input type="checkbox" checked={sheet.notesRed} onChange={(event) => patch({ notesRed: event.target.checked })} />
        <span>備考を赤字にする</span>
      </label>
      <button className="btn" type="button" onClick={onExcel}>
        Excel（.xlsx）をダウンロード
      </button>
    </section>
  );
}

function MaterialInputs({ row, onChange, onRemove }: { row: MaterialRow; onChange: (next: MaterialRow) => void; onRemove: () => void }) {
  return (
    <div className="cost-grid materials">
      <input aria-label="材料名" value={row.name} onChange={(event) => onChange({ ...row, name: event.target.value })} />
      <input aria-label="工程" value={row.process} onChange={(event) => onChange({ ...row, process: event.target.value })} />
      <input aria-label="荷姿" value={row.pack} onChange={(event) => onChange({ ...row, pack: event.target.value })} />
      <input className="cost-input" aria-label="仕入価格" inputMode="decimal" value={row.price} onChange={(event) => onChange({ ...row, price: event.target.value })} />
      <input className="cost-input" aria-label="1セット重量kg" inputMode="decimal" value={row.weight} onChange={(event) => onChange({ ...row, weight: event.target.value })} />
      <input className="cost-input" aria-label="塗布量㎡/kg" inputMode="decimal" value={row.coverage} onChange={(event) => onChange({ ...row, coverage: event.target.value })} />
      <input className="cost-input" aria-label="塗り回数" inputMode="decimal" value={row.coats} onChange={(event) => onChange({ ...row, coats: event.target.value })} />
      <button className="btn danger" type="button" onClick={onRemove}>
        ×
      </button>
    </div>
  );
}

function ProfitTable({
  title,
  material,
  labor,
  extra,
  cost,
  net,
  profit,
}: {
  title: string;
  material: number;
  labor: number;
  extra: number;
  cost: number;
  net: number;
  profit: number;
}) {
  const rate = net === 0 ? 0 : (profit / net) * 100;
  const tone = profit < 0 ? "loss" : "gain";
  return (
    <div className="stack">
      <h3>{title}</h3>
      <p>材料代 {yen(material)}円 ／ 手間 {yen(labor)}円 ／ 追加原価 {yen(extra)}円</p>
      <p>原価合計（税抜） {yen(cost)}円</p>
      <p>見積 値引後小計（税抜） {formatSheetNumber(net)}円</p>
      <p className={tone}>
        利益 {formatSheetNumber(profit)}円 ／ 利益率 {rate.toFixed(1)}%
      </p>
    </div>
  );
}
