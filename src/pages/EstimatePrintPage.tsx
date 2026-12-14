import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { EstimateSheet } from "../components/EstimateSheet.tsx";
import { Banner } from "../components/ui.tsx";
import { getEstimate } from "../lib/api.ts";
import { branchProfile } from "../lib/branches.ts";
import { useCompany } from "../components/CompanyContext.tsx";
import { parseCostSheet } from "../lib/estimateCost.ts";
import { buildEstimateXlsx, downloadEstimateXlsx } from "../lib/estimateWorkbook.ts";
import { toMessage } from "../lib/errors.ts";
import { formatDateJa, lineAmount } from "../lib/money.ts";
import { formatQuantityLabel, formatSheetNumber, quoteTotals } from "../lib/quoteMath.ts";
import type { EstimateDetail } from "../lib/types.ts";

export function EstimatePrintPage() {
  const { id } = useParams();
  const { settings } = useCompany();
  const navigate = useNavigate();
  const [estimate, setEstimate] = useState<EstimateDetail | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!id) return;
      setLoading(true);
      try {
        const detail = await getEstimate(id);
        if (!active) return;
        if (!detail) setError("見積が見つかりません。");
        setEstimate(detail);
      } catch (caught) {
        if (active) setError(toMessage(caught));
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [id]);

  if (loading) return <p className="fine">読み込み中…</p>;
  if (error || !estimate) return <Banner tone="error">{error || "見積が見つかりません。"}</Banner>;

  const cost = parseCostSheet(estimate.costSheet);
  const totals = quoteTotals(
    estimate.items.map((item) => ({ rowType: item.rowType, quantity: item.quantity, unitPrice: item.unitPrice })),
    estimate.discountAmount,
    estimate.taxRate || 0.1,
  );
  const percent = Math.round((estimate.taxRate || 0.1) * 100);

  return (
    <div className="stack">
      <div className="row-actions no-print">
        <button type="button" className="btn quiet" onClick={() => navigate(`/estimates/${estimate.id}`)}>
          編集へ戻る
        </button>
        <button type="button" className="btn" onClick={() => window.print()}>
          印刷 / PDFに保存
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            const bytes = buildEstimateXlsx({
              customerName: estimate.customerName,
              estimateNo: estimate.estimateNo,
              issueDateLabel: formatDateJa(estimate.issueDate),
              expiryLabel: estimate.expiryText || formatDateJa(estimate.validUntil),
              branch: branchProfile(settings.branches, estimate.branchKey),
              rows: estimate.items.slice(0, 12).map((item) => ({
                rowType: item.rowType,
                name: item.itemName,
                quantity: item.quantity,
                unitPrice: item.unitPrice,
                quantityLabel: item.rowType === "item" ? formatQuantityLabel(item.quantity, item.unit) : "",
              })),
              discount: totals.discount,
              taxRate: estimate.taxRate || 0.1,
              notes: estimate.notes,
              notesRed: cost.notesRed,
              cost,
            });
            downloadEstimateXlsx(bytes, `${estimate.estimateNo || "estimate"}.xlsx`);
          }}
        >
          スプレッドシートで開く
        </button>
      </div>
      <p className="fine no-print">印刷すると見積書だけが出ます。原価計算は印刷されません。</p>
      <EstimateSheet
        customerName={estimate.customerName}
        expiryLabel={estimate.expiryText || formatDateJa(estimate.validUntil)}
        total={totals.total}
        estimateNo={estimate.estimateNo}
        issueDateLabel={formatDateJa(estimate.issueDate)}
        branch={branchProfile(settings.branches, estimate.branchKey)}
        rows={estimate.items.map((item) => ({
          key: item.id,
          rowType: item.rowType,
          name: item.itemName,
          quantityLabel: item.rowType === "item" ? formatQuantityLabel(item.quantity, item.unit) : "",
          priceLabel: item.rowType === "item" ? formatSheetNumber(item.unitPrice) : "",
          amountLabel: item.rowType === "item" ? formatSheetNumber(lineAmount(item.quantity, item.unitPrice)) : "",
        }))}
        gross={totals.gross}
        discount={totals.discount}
        net={totals.net}
        tax={totals.tax}
        taxPercentLabel={`${percent}％`}
        notes={estimate.notes}
        notesRed={cost.notesRed}
      />
    </div>
  );
}
