import type { BranchProfile } from "../lib/branches.ts";
import { formatSheetNumber, type RowType } from "../lib/quoteMath.ts";
import { Hanko } from "./Hanko.tsx";

export type SheetRow = {
  key: string;
  rowType: RowType;
  name: string;
  quantityLabel: string;
  priceLabel: string;
  amountLabel: string;
};

export function EstimateSheet({
  customerName,
  expiryLabel,
  total,
  estimateNo,
  issueDateLabel,
  branch,
  rows,
  gross,
  discount,
  net,
  tax,
  taxPercentLabel,
  notes,
  notesRed,
}: {
  customerName: string;
  expiryLabel: string;
  total: number;
  estimateNo: string;
  issueDateLabel: string;
  branch: BranchProfile;
  rows: SheetRow[];
  gross: number;
  discount: number;
  net: number;
  tax: number;
  taxPercentLabel: string;
  notes: string;
  notesRed: boolean;
}) {
  const padded = rows.slice(0, 12);
  while (padded.length < 8) padded.push({ key: `blank-${padded.length}`, rowType: "item", name: "", quantityLabel: "", priceLabel: "", amountLabel: "" });
  return (
    <article className="quote-sheet">
      <header className="quote-banner">見 積 書</header>
      <div className="quote-head">
        <div className="quote-left">
          <p className="quote-addressee">{customerName || "　　　　"} 様</p>
          <p>下記の通りお見積り申し上げます。</p>
          <p className="quote-expiry">＜有効期限＞ {expiryLabel}</p>
          <div className="quote-amount">
            <span>お見積金額（税込）</span>
            <strong>
              {formatSheetNumber(total)}
              <small>円</small>
            </strong>
          </div>
        </div>
        <div className="quote-right">
          <p>No. {estimateNo || "—"}</p>
          <p>発行日 {issueDateLabel}</p>
          <div className="quote-company">
            <Hanko label={branch.companyName} />
            <strong>{branch.companyName}</strong>
            {branch.lines.map((line) => (
              <span key={line}>{line}</span>
            ))}
          </div>
        </div>
      </div>
      <table className="quote-table">
        <thead>
          <tr>
            <th>商品名</th>
            <th>数量</th>
            <th>単価</th>
            <th>金額</th>
          </tr>
        </thead>
        <tbody>
          {padded.map((row, index) => (
            <tr key={row.key} className={index % 2 === 0 ? "odd" : "even"}>
              {row.rowType === "item" ? (
                <>
                  <td>{row.name}</td>
                  <td className="num">{row.quantityLabel}</td>
                  <td className="num">{row.priceLabel}</td>
                  <td className="num">{row.amountLabel}</td>
                </>
              ) : (
                <td className={`span ${row.rowType}`} colSpan={4}>
                  {row.name}
                </td>
              )}
            </tr>
          ))}
          <tr className="sum">
            <td>小計</td>
            <td />
            <td />
            <td className="num">{formatSheetNumber(gross)}</td>
          </tr>
          <tr className="sum">
            <td>調整値引</td>
            <td />
            <td />
            <td className="num">{discount > 0 ? `▲${formatSheetNumber(discount)}` : "0"}</td>
          </tr>
          <tr className="sum">
            <td>値引後小計</td>
            <td />
            <td />
            <td className="num">{formatSheetNumber(net)}</td>
          </tr>
        </tbody>
      </table>
      <div className="quote-totals">
        <div>
          <span>小計</span>
          <strong>{formatSheetNumber(net)}</strong>
        </div>
        <div>
          <span>消費税【{taxPercentLabel}】</span>
          <strong>{formatSheetNumber(tax)}</strong>
        </div>
        <div>
          <span>合計</span>
          <strong>{formatSheetNumber(total)}</strong>
        </div>
      </div>
      <section className={notesRed ? "quote-notes red" : "quote-notes"}>
        <h2>備考</h2>
        <p>{notes || "　"}</p>
      </section>
    </article>
  );
}
