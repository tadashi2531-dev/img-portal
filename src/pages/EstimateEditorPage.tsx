import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.tsx";
import { DraftRestored, useFieldDraft } from "../components/fieldDraft.tsx";
import { StatusPill } from "../components/StatusPill.tsx";
import { primaryEmail, useCompany } from "../components/CompanyContext.tsx";
import { MailSendPanel } from "../components/MailSendPanel.tsx";
import { CostPanel } from "../components/CostPanel.tsx";
import { EstimateSheet } from "../components/EstimateSheet.tsx";
import { FieldMic, useVoiceApply } from "../components/VoiceContext.tsx";
import { Banner, HazardStripe, SelectField, TextArea, TextField } from "../components/ui.tsx";
import { renderQuotePdf } from "../lib/documentPdf.ts";
import { useUnsaved } from "../components/unsaved.tsx";
import { branchProfile } from "../lib/branches.ts";
import { costMath, defaultCostSheet, parseCostSheet, sellingUnitPrice, type CostSheet } from "../lib/estimateCost.ts";
import { buildEstimateXlsx } from "../lib/estimateWorkbook.ts";
import { applySpeechCommand, parseEstimateSpeech } from "../lib/estimateVoice.ts";
import { duplicateEstimate, getEstimate, listCustomers, saveEstimate, suggestEstimateNo, type EstimateLineInput } from "../lib/api.ts";
import { markEstimateOrdered, sendAiInbox } from "../lib/portalApi.ts";
import { buildEstimateEmail } from "../lib/emailDraft.ts";
import { toMessage } from "../lib/errors.ts";
import {
  addDaysISO,
  formatDateJa,
  formatYen,
  isDiscount,
  lineAmount,
  parseDecimal,
  parsePercent,
  parseYen,
  percentToRate,
  rateToPercentInput,
  todayISO,
} from "../lib/money.ts";
import { formatQuantityLabel, formatSheetNumber, quoteTotals, type RowType } from "../lib/quoteMath.ts";
import {
  ESTIMATE_STATUSES,
  STATUS_LABEL,
  UNIT_SUGGESTIONS,
  type Customer,
  type EstimateDetail,
  type EstimateStatus,
} from "../lib/types.ts";

type LineForm = {
  key: string;
  id?: string;
  rowType: RowType;
  itemName: string;
  spec: string;
  quantity: string;
  unit: string;
  unitPrice: string;
};

type EstimateForm = {
  estimateNo: string;
  customerId: string;
  createCustomer: boolean;
  newCustomerName: string;
  newCustomerContact: string;
  newCustomerAddress: string;
  siteName: string;
  title: string;
  issueDate: string;
  validUntil: string;
  notes: string;
  status: EstimateStatus;
  taxPercent: string;
  branchKey: "shimane" | "miyagi";
  expiryText: string;
  discount: string;
  cost: CostSheet;
  lines: LineForm[];
};

type LocationState = { duplicatedFrom?: string; justSaved?: boolean } | null;

function blankLine(): LineForm {
  return {
    key: crypto.randomUUID(),
    rowType: "item",
    itemName: "",
    spec: "",
    quantity: "1",
    unit: "㎡",
    unitPrice: "0",
  };
}

function discountLine(): LineForm {
  return {
    key: crypto.randomUUID(),
    rowType: "item",
    itemName: "値引き",
    spec: "",
    quantity: "1",
    unit: "式",
    unitPrice: "-",
  };
}

function emptyForm(estimateNo = ""): EstimateForm {
  const issueDate = todayISO();
  return {
    estimateNo,
    customerId: "",
    createCustomer: false,
    newCustomerName: "",
    newCustomerContact: "",
    newCustomerAddress: "",
    siteName: "",
    title: "",
    issueDate,
    validUntil: addDaysISO(issueDate, 30),
    notes: "",
    status: "draft",
    taxPercent: "10",
    branchKey: "shimane",
    expiryText: "",
    discount: "0",
    cost: defaultCostSheet(),
    lines: [blankLine()],
  };
}

function fromDetail(detail: EstimateDetail): EstimateForm {
  return {
    estimateNo: detail.estimateNo,
    customerId: detail.customerId ?? "",
    createCustomer: false,
    newCustomerName: "",
    newCustomerContact: "",
    newCustomerAddress: "",
    siteName: detail.siteName,
    title: detail.title,
    issueDate: detail.issueDate ?? "",
    validUntil: detail.validUntil ?? "",
    notes: detail.notes,
    status: detail.status,
    taxPercent: rateToPercentInput(detail.taxRate || 0.1),
    branchKey: detail.branchKey,
    expiryText: detail.expiryText,
    discount: String(detail.discountAmount || 0),
    cost: parseCostSheet(detail.costSheet),
    lines:
      detail.items.length > 0
        ? detail.items.map((item) => ({
            key: item.id,
            id: item.id,
            rowType: item.rowType,
            itemName: item.itemName,
            spec: item.spec,
            quantity: String(item.quantity),
            unit: item.unit,
            unitPrice: String(item.unitPrice),
          }))
        : [blankLine()],
  };
}

function isIgnorable(line: LineForm): boolean {
  if (line.rowType !== "item") return !line.itemName.trim();
  return !line.itemName.trim() && !line.spec.trim() && (line.unitPrice.trim() === "" || line.unitPrice.trim() === "0");
}

function collectLines(lines: LineForm[]): { error: string | null; items: EstimateLineInput[] } {
  const items: EstimateLineInput[] = [];
  for (const line of lines) {
    if (isIgnorable(line)) continue;
    const itemName = line.itemName.trim();
    if (!itemName) return { error: "品名を入力してください。", items: [] };
    if (line.rowType !== "item") {
      items.push({ id: line.id, rowType: line.rowType, itemName, spec: line.spec, quantity: 0, unit: "", unitPrice: 0 });
      continue;
    }
    const quantity = parseDecimal(line.quantity);
    const unitPrice = parseYen(line.unitPrice);
    if (quantity == null || quantity < 0 || unitPrice == null) {
      return { error: `「${itemName}」の数量は0以上、単価は数値にしてください。値引きは単価をマイナスにします。`, items: [] };
    }
    items.push({
      id: line.id,
      rowType: "item",
      itemName,
      spec: line.spec,
      quantity,
      unit: line.unit,
      unitPrice,
    });
  }
  return { error: null, items };
}

export function EstimateEditorPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state ?? null) as LocationState;
  const { setDirty } = useUnsaved();
  const { settings } = useCompany();
  const { session } = useAuth();
  useVoiceApply(({ transcript }) => {
    const command = parseEstimateSpeech(transcript);
    if (command.kind === "unknown") {
      setFreeInstruction(transcript.trim());
      setNotice("この指示は画面の項目に直せません。AIに送るボタンで下書きに回せます。保存はしていません。");
      return;
    }
    if (command.kind === "confirm") {
      setNotice("見積の編集中です。過去の見積から作る画面で、選んだ見積の確定に使えます。");
      return;
    }
    const next = applySpeechCommand(form, command);
    if (!next) return;
    setUndoForm(form);
    setForm(next);
    setFreeInstruction("");
    setNotice(`${command.label}保存はしていません。`);
  });
  const mailRef = useRef<HTMLDivElement>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [form, setForm] = useState<EstimateForm>(() => emptyForm());
  const [notesPersisted, setNotesPersisted] = useState<string | null>(null);
  const [baseline, setBaseline] = useState("");
  const notesDraft = useFieldDraft({
    userId: session?.user.id,
    scope: id ? `estimate:${id}` : "estimate:new",
    field: "notes",
    value: form.notes,
    persisted: notesPersisted,
    allowRestore: !state?.duplicatedFrom,
    onRestore: (notes) => setForm((current) => ({ ...current, notes })),
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [undoForm, setUndoForm] = useState<EstimateForm | null>(null);
  const [freeInstruction, setFreeInstruction] = useState("");
  const [showMail, setShowMail] = useState(false);
  const [copied, setCopied] = useState("");
  const [orderedOn, setOrderedOn] = useState(todayISO);

  const dirty = baseline !== "" && JSON.stringify(form) !== baseline;

  useEffect(() => {
    setDirty(dirty);
    return () => setDirty(false);
  }, [dirty, setDirty]);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError("");
      setNotesPersisted(null);
      try {
        const loadedCustomers = await listCustomers();
        if (!active) return;
        setCustomers(loadedCustomers);
        if (!id) {
          const estimateNo = await suggestEstimateNo();
          if (!active) return;
          const next = emptyForm(estimateNo);
          setForm(next);
          setNotesPersisted(next.notes);
          setBaseline(JSON.stringify(next));
          setNotice("");
        } else {
          const detail = await getEstimate(id);
          if (!active) return;
          if (!detail) {
            setError("見積が見つかりません。");
            setBaseline("");
          } else {
            const next = fromDetail(detail);
            setForm(next);
            setNotesPersisted(next.notes);
            setBaseline(JSON.stringify(next));
            if (state?.duplicatedFrom) {
              setNotice(
                `${state.duplicatedFrom} をベースに下書きを作りました。発行日は本日、有効期限は30日後です。必要なら直して保存してください。`,
              );
            } else if (state?.justSaved) {
              setNotice("保存しました。");
            }
          }
        }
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
  }, [id, state?.duplicatedFrom, state?.justSaved]);

  function patch(partial: Partial<EstimateForm>) {
    setForm((current) => ({ ...current, ...partial }));
  }

  function patchLine(key: string, partial: Partial<LineForm>) {
    setForm((current) => ({
      ...current,
      lines: current.lines.map((line) => (line.key === key ? { ...line, ...partial } : line)),
    }));
  }

  function moveLine(index: number, direction: -1 | 1) {
    setForm((current) => {
      const next = current.lines.slice();
      const target = index + direction;
      const row = next[index];
      const other = next[target];
      if (!row || !other) return current;
      next[index] = other;
      next[target] = row;
      return { ...current, lines: next };
    });
  }

  const preview = useMemo(() => {
    const percent = parsePercent(form.taxPercent);
    const taxRate = percent == null ? 0.1 : percentToRate(percent);
    const priced = form.lines.map((line) => {
      const quantity = parseDecimal(line.quantity);
      const unitPrice = parseYen(line.unitPrice);
      const amount = quantity == null || unitPrice == null ? null : lineAmount(quantity, unitPrice);
      return { line, quantity, unitPrice, amount };
    });
    const items = collectLines(form.lines).items;
    const quote = quoteTotals(
      items.map((item) => ({ rowType: item.rowType ?? "item", quantity: item.quantity, unitPrice: item.unitPrice })),
      parseYen(form.discount) ?? 0,
      taxRate,
    );
    const totals = { subtotal: quote.net, tax: quote.tax, total: quote.total, gross: quote.gross, discount: quote.discount };
    return { percent, taxRate, priced, items, totals };
  }, [form.lines, form.taxPercent, form.discount]);

  const customerName = form.createCustomer
    ? form.newCustomerName.trim()
    : (customers.find((customer) => customer.id === form.customerId)?.name ?? "");

  const mail = buildEstimateEmail({
    estimateNo: form.estimateNo.trim() || "（未設定）",
    customerName,
    siteName: form.siteName.trim(),
    title: form.title.trim(),
    issueDate: form.issueDate || null,
    validUntil: form.validUntil || null,
    notes: form.notes,
    companyName: settings.companyName,
    trade: settings.trade,
    email: primaryEmail(settings),
    lines: preview.items.map((item) => ({
      itemName: item.itemName,
      spec: item.spec.trim(),
      quantity: item.quantity,
      unit: item.unit.trim(),
      unitPrice: item.unitPrice,
      amount: lineAmount(item.quantity, item.unitPrice),
    })),
    subtotal: preview.totals.subtotal,
    taxRate: preview.taxRate,
    tax: preview.totals.tax,
    total: preview.totals.total,
  });

  function validate(): string | null {
    if (!form.estimateNo.trim()) return "見積番号を入力してください。";
    if (form.createCustomer && !form.newCustomerName.trim()) return "新しい得意先の名前を入力してください。";
    if (preview.percent == null) return "消費税率は0から100までの数値にしてください。";
    return collectLines(form.lines).error;
  }

  async function persist(): Promise<string | null> {
    const problem = validate();
    if (problem) {
      setError(problem);
      setNotice("");
      return null;
    }
    if (preview.percent == null) return null;
    setSaving(true);
    setError("");
    try {
      const savedId = await saveEstimate({
        id,
        estimateNo: form.estimateNo,
        customerId: form.createCustomer ? null : form.customerId || null,
        newCustomer: form.createCustomer
          ? {
              name: form.newCustomerName,
              contact: form.newCustomerContact,
              address: form.newCustomerAddress,
            }
          : null,
        siteName: form.siteName,
        title: form.title,
        issueDate: form.issueDate,
        validUntil: form.validUntil,
        status: form.status,
        notes: form.notes,
        taxPercent: preview.percent,
        discountAmount: preview.totals.discount,
        branchKey: form.branchKey,
        expiryText: form.expiryText,
        costSheet: form.cost,
        lines: preview.items,
      });
      const fresh = await getEstimate(savedId);
      const loadedCustomers = await listCustomers();
      setCustomers(loadedCustomers);
      notesDraft.commit(fresh?.notes ?? form.notes);
      if (fresh) {
        const next = fromDetail(fresh);
        setForm(next);
        setNotesPersisted(next.notes);
        setBaseline(JSON.stringify(next));
      }
      if (!id) {
        navigate(`/estimates/${savedId}`, { replace: true, state: { justSaved: true } });
      } else {
        setNotice("保存しました。");
      }
      return savedId;
    } catch (caught) {
      setError(toMessage(caught));
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await persist();
  }

  async function markOrdered() {
    const savedId = dirty || !id ? await persist() : id;
    if (!savedId) return;
    setSaving(true);
    setError("");
    try {
      await markEstimateOrdered(savedId, orderedOn || todayISO());
      patch({ status: "accepted" });
      setNotice("受注にしました。受注一覧に入ります。メールは送っていません。");
    } catch (caught) {
      setError(toMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  async function printQuote() {
    const savedId = dirty || !id ? await persist() : id;
    if (!savedId) return;
    navigate(`/estimates/${savedId}/print`);
  }

  function openMail() {
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setError("");
    setShowMail(true);
    window.setTimeout(() => mailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
  }

  async function copyMail() {
    const text = `件名：${mail.subject}\n\n${mail.body}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied("件名と本文をコピーしました。");
    } catch {
      setCopied("コピーできませんでした。下の文章を選択してコピーしてください。");
    }
  }

  async function duplicate() {
    if (!id) return;
    if (dirty && !window.confirm("保存していない変更は複製に含まれません。このまま複製しますか？")) return;
    setSaving(true);
    setError("");
    try {
      const created = await duplicateEstimate(id);
      navigate(`/estimates/${created.id}`, { state: { duplicatedFrom: created.fromNo } });
    } catch (caught) {
      setError(toMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  async function suggestNo() {
    try {
      patch({ estimateNo: await suggestEstimateNo() });
    } catch (caught) {
      setError(toMessage(caught));
    }
  }

  if (loading) return <p className="fine">読み込み中…</p>;

  return (
    <form className="stack" onSubmit={(event) => void onSubmit(event)}>
      <div className="page-head">
        <div>
          <h1>{id ? "見積を編集" : "見積を作成"}</h1>
          <p className="lead">金額は入力に合わせて計算します。保存した内容が印刷と次回の下書きの元になります。</p>
        </div>
        {id ? <StatusPill status={form.status} /> : null}
      </div>
      {error ? <Banner tone="error">{error}</Banner> : null}
      {notice ? (
        <div className="voice-toast">
          <Banner tone="ok">{notice}</Banner>
          {undoForm ? (
            <button className="btn quiet" type="button" onClick={() => { setForm(undoForm); setUndoForm(null); setNotice("一つ戻しました。保存はしていません。"); }}>
              元に戻す
            </button>
          ) : null}
          {freeInstruction ? (
            <button
              className="btn quiet"
              type="button"
              onClick={() =>
                void sendAiInbox(`見積 ${id ?? "未保存"} ${form.estimateNo}\n${freeInstruction}`)
                  .then(() => setNotice("指示をAIの下書きへ送りました。見積そのものはまだ保存していません。"))
                  .catch((caught: unknown) => setError(toMessage(caught)))
              }
            >
              この指示をAIに送る
            </button>
          ) : null}
        </div>
      ) : null}

      <section className="card stack">
        <h2>見出し</h2>
        <div className="grid-2">
          <TextField label="見積番号" value={form.estimateNo} onChange={(estimateNo) => patch({ estimateNo })} required />
          <div className="field">
            <span>番号の提案</span>
            <button className="btn quiet" type="button" onClick={() => void suggestNo()}>
              EST-年-連番を入れる
            </button>
          </div>
          <TextField label="受注日" type="date" value={orderedOn} onChange={setOrderedOn} />
          <div className="field">
            <span>受注</span>
            <button className="btn" type="button" disabled={saving} onClick={() => void markOrdered()}>
              受注にする
            </button>
          </div>
          <SelectField label="状態" value={form.status} onChange={(value) => patch({ status: value as EstimateStatus })}>
            {ESTIMATE_STATUSES.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABEL[status]}
              </option>
            ))}
          </SelectField>
          <TextField label="発行日" type="date" value={form.issueDate} onChange={(issueDate) => patch({ issueDate })} />
          <TextField label="有効期限" type="date" value={form.validUntil} onChange={(validUntil) => patch({ validUntil })} />
          <SelectField label="拠点" value={form.branchKey} onChange={(branchKey) => patch({ branchKey: branchKey === "miyagi" ? "miyagi" : "shimane" })}>
            <option value="shimane">島根本社</option>
            <option value="miyagi">宮城営業所</option>
          </SelectField>
          <TextField label="有効期限の表示" value={form.expiryText} onChange={(expiryText) => patch({ expiryText })} placeholder="空なら日付を使います" />
          <TextField label="現場名" value={form.siteName} onChange={(siteName) => patch({ siteName })} />
          <FieldMic separator=" " value={form.siteName} onChange={(siteName) => patch({ siteName })} />
          <TextField label="件名" value={form.title} onChange={(title) => patch({ title })} />
          <FieldMic separator=" " value={form.title} onChange={(title) => patch({ title })} />
        </div>
        <div className="segment" role="group" aria-label="得意先の選び方">
          <button type="button" className={!form.createCustomer ? "on" : ""} onClick={() => patch({ createCustomer: false })}>
            登録済みから選ぶ
          </button>
          <button type="button" className={form.createCustomer ? "on" : ""} onClick={() => patch({ createCustomer: true })}>
            新しく登録
          </button>
        </div>
        {form.createCustomer ? (
          <div className="grid-2">
            <TextField
              label="得意先名"
              value={form.newCustomerName}
              onChange={(newCustomerName) => patch({ newCustomerName })}
              required
            />
            <TextField
              label="連絡先"
              value={form.newCustomerContact}
              onChange={(newCustomerContact) => patch({ newCustomerContact })}
            />
            <TextField
              label="住所"
              value={form.newCustomerAddress}
              onChange={(newCustomerAddress) => patch({ newCustomerAddress })}
            />
          </div>
        ) : (
          <SelectField label="得意先" value={form.customerId} onChange={(customerId) => patch({ customerId })}>
            <option value="">未選択</option>
            {customers.map((customer) => (
              <option key={customer.id} value={customer.id}>
                {customer.name}
              </option>
            ))}
          </SelectField>
        )}
        <TextArea label="備考" value={form.notes} onChange={(notes) => patch({ notes })} />
        <FieldMic value={form.notes} onChange={(notes) => patch({ notes })} />
        <DraftRestored active={notesDraft.restored} onDiscard={notesDraft.discard} />
      </section>

      <div className="estimate-workspace">
        <EstimateSheet
          customerName={customerName}
          expiryLabel={form.expiryText.trim() || formatDateJa(form.validUntil)}
          total={preview.totals.total}
          estimateNo={form.estimateNo}
          issueDateLabel={formatDateJa(form.issueDate)}
          branch={branchProfile(settings.branches, form.branchKey)}
          rows={form.lines.filter((line) => line.itemName.trim() || line.rowType === "item").map((line) => {
            if (line.rowType !== "item") return { key: line.key, rowType: line.rowType, name: line.itemName, quantityLabel: "", priceLabel: "", amountLabel: "" };
            const quantity = parseDecimal(line.quantity) ?? 0;
            const unitPrice = parseYen(line.unitPrice) ?? 0;
            return {
              key: line.key,
              rowType: line.rowType,
              name: line.itemName,
              quantityLabel: formatQuantityLabel(quantity, line.unit),
              priceLabel: formatSheetNumber(unitPrice),
              amountLabel: formatSheetNumber(lineAmount(quantity, unitPrice)),
            };
          })}
          gross={preview.totals.gross}
          discount={preview.totals.discount}
          net={preview.totals.subtotal}
          tax={preview.totals.tax}
          taxPercentLabel={`${form.taxPercent || "10"}％`}
          notes={form.notes}
          notesRed={form.cost.notesRed}
        />
        <CostPanel
          sheet={form.cost}
          net={preview.totals.subtotal}
          onChange={(cost) => patch({ cost })}
          onSyncArea={() => {
            const area = String(costMath(form.cost).totalArea);
            setUndoForm(form);
            setForm((current) => ({
              ...current,
              lines: current.lines.map((line) => (line.rowType === "item" && line.unit.includes("㎡") ? { ...line, quantity: area } : line)),
            }));
            setNotice("合計面積を㎡の明細へ入れました。保存はしていません。");
          }}
          onApplyPrice={(index) => {
            const math = costMath(form.cost);
            const material = form.cost.materials[index];
            const price = sellingUnitPrice(math.materials[index]?.unitPerSqm ?? 0, Number(form.cost.laborUnit) || 0, Number(form.cost.laborCoats) || 0);
            setUndoForm(form);
            setForm((current) => {
              const target = current.lines.findIndex((line) => line.rowType === "item" && (line.itemName === material?.name || line.unit.includes("㎡")));
              const nextLine: LineForm = {
                key: crypto.randomUUID(),
                rowType: "item",
                itemName: material?.name || "塗装",
                spec: "",
                quantity: String(math.totalArea || 1),
                unit: "㎡",
                unitPrice: String(price),
              };
              if (target < 0) return { ...current, lines: [...current.lines, nextLine] };
              return {
                ...current,
                lines: current.lines.map((line, lineIndex) =>
                  lineIndex === target ? { ...line, itemName: line.itemName || nextLine.itemName, quantity: nextLine.quantity, unit: "㎡", unitPrice: String(price) } : line,
                ),
              };
            });
            setNotice(`売価を${price.toLocaleString("ja-JP")}円/㎡にしました。保存はしていません。`);
          }}
          onExcel={() => {
            const bytes = buildEstimateXlsx({
              customerName,
              estimateNo: form.estimateNo,
              issueDateLabel: formatDateJa(form.issueDate),
              expiryLabel: form.expiryText.trim() || formatDateJa(form.validUntil),
              branch: branchProfile(settings.branches, form.branchKey),
              rows: preview.items.filter((item) => (item.rowType ?? "item") === "item").map((item) => ({
                name: item.itemName,
                quantityLabel: formatQuantityLabel(item.quantity, item.unit),
                priceLabel: formatSheetNumber(item.unitPrice),
                amount: lineAmount(item.quantity, item.unitPrice),
              })),
              gross: preview.totals.gross,
              discount: preview.totals.discount,
              net: preview.totals.subtotal,
              tax: preview.totals.tax,
              total: preview.totals.total,
              notes: form.notes,
              cost: form.cost,
            });
            const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
              type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            });
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            link.download = `${form.estimateNo || "estimate"}.xlsx`;
            link.click();
            URL.revokeObjectURL(url);
          }}
        />
      </div>

      <section className="card stack">
        <h2>明細</h2>
        <datalist id="unit-suggestions">
          {UNIT_SUGGESTIONS.map((unit) => (
            <option key={unit} value={unit} />
          ))}
        </datalist>
        {form.lines.map((line, index) => {
          const priced = preview.priced[index];
          return (
            <div key={line.key} className="line-card">
              <div className="line-grid">
                <label className="field">
                  <span>行の種類</span>
                  <select value={line.rowType} onChange={(event) => patchLine(line.key, { rowType: event.target.value as RowType })}>
                    <option value="item">商品</option>
                    <option value="heading">見出し</option>
                    <option value="section">区分</option>
                    <option value="note">注記</option>
                  </select>
                </label>
                <TextField label="品名" value={line.itemName} onChange={(itemName) => patchLine(line.key, { itemName })} />
                <TextField label="仕様" value={line.spec} onChange={(spec) => patchLine(line.key, { spec })} />
                <TextField
                  label="数量"
                  value={line.quantity}
                  inputMode="decimal"
                  onChange={(quantity) => patchLine(line.key, { quantity })}
                />
                <TextField
                  label="単位"
                  value={line.unit}
                  list="unit-suggestions"
                  placeholder="㎡ / m / 式"
                  onChange={(unit) => patchLine(line.key, { unit })}
                />
                <TextField
                  label="単価"
                  value={line.unitPrice}
                  inputMode="text"
                  placeholder="値引きは -1000"
                  onChange={(unitPrice) => patchLine(line.key, { unitPrice })}
                />
                <div className="field">
                  <span>金額</span>
                  <strong className={`money line-amount${priced?.amount != null && isDiscount(priced.amount) ? " discount" : ""}`}>
                    {priced?.amount == null ? "—" : formatYen(priced.amount)}
                  </strong>
                </div>
              </div>
              <div className="row-actions">
                <button className="btn quiet" type="button" disabled={index === 0} onClick={() => moveLine(index, -1)}>
                  上へ
                </button>
                <button
                  className="btn quiet"
                  type="button"
                  disabled={index === form.lines.length - 1}
                  onClick={() => moveLine(index, 1)}
                >
                  下へ
                </button>
                <button
                  className="btn danger"
                  type="button"
                  onClick={() =>
                    patch({
                      lines: form.lines.length === 1 ? [blankLine()] : form.lines.filter((item) => item.key !== line.key),
                    })
                  }
                >
                  行を削除
                </button>
              </div>
            </div>
          );
        })}
        <p className="fine">金額は数量×単価です。値引きと端数調整は、単価をマイナスにしてください。</p>
        <div className="row-actions">
          <button className="btn quiet" type="button" onClick={() => patch({ lines: [...form.lines, blankLine()] })}>
            行を追加
          </button>
          <button className="btn quiet" type="button" onClick={() => patch({ lines: [...form.lines, discountLine()] })}>
            値引き行を追加
          </button>
          <button className="btn quiet" type="button" onClick={() => patch({ lines: [...form.lines, { ...blankLine(), rowType: "heading", itemName: "＜見出し＞", quantity: "0", unitPrice: "0" }] })}>
            見出しを追加
          </button>
          <button className="btn quiet" type="button" onClick={() => patch({ lines: [...form.lines, { ...blankLine(), rowType: "section", itemName: "区分", quantity: "0", unitPrice: "0" }] })}>
            区分を追加
          </button>
          <button className="btn quiet" type="button" onClick={() => patch({ lines: [...form.lines, { ...blankLine(), rowType: "note", itemName: "※", quantity: "0", unitPrice: "0" }] })}>
            注記を追加
          </button>
        </div>
      </section>

      <section className="card totals">
        <div className="total-row">
          <span>小計</span>
          <strong className="money">{formatYen(preview.totals.gross)}</strong>
        </div>
        <label className="total-row">
          <span>調整値引（円）</span>
          <input className="tax-input" inputMode="numeric" value={form.discount} onChange={(event) => patch({ discount: event.target.value })} aria-label="調整値引" />
        </label>
        <div className="total-row">
          <span>値引後小計</span>
          <strong className={`money${isDiscount(preview.totals.subtotal) ? " discount" : ""}`}>{formatYen(preview.totals.subtotal)}</strong>
        </div>
        <label className="total-row">
          <span>消費税率（%）</span>
          <input
            className="tax-input"
            inputMode="decimal"
            value={form.taxPercent}
            onChange={(event) => patch({ taxPercent: event.target.value })}
            aria-label="消費税率（%）"
          />
        </label>
        <div className="total-row">
          <span>消費税</span>
          <strong className={`money${isDiscount(preview.totals.tax) ? " discount" : ""}`}>{formatYen(preview.totals.tax)}</strong>
        </div>
        <div className="total-row grand">
          <span>合計（税込）</span>
          <strong className={`money${isDiscount(preview.totals.total) ? " discount" : ""}`}>{formatYen(preview.totals.total)}</strong>
        </div>
      </section>

      <div className="savebar">
        <button className="btn" type="submit" disabled={saving}>
          {saving ? "保存中…" : "保存する"}
        </button>
        <button className="btn quiet" type="button" disabled={saving} onClick={() => void printQuote()}>
          印刷 / PDF
        </button>
        <button className="btn quiet" type="button" onClick={openMail}>
          メール下書きを作る
        </button>
      </div>

      {showMail ? (
        <section className="card mail-card stack" ref={mailRef}>
          <HazardStripe />
          <div className="mail-head">
            <h2>メール下書き</h2>
            <span className="pill pill-sent">担当者の確認待ち</span>
          </div>
          <p className="fine">表示中の内容で下書きを作ります。保存前の変更も含みます。見積書PDFを添付して送ります。</p>
          <TextField label="件名" value={mail.subject} readOnly onChange={() => undefined} />
          <label className="field">
            <span>本文</span>
            <textarea readOnly rows={16} value={mail.body} />
          </label>
          <MailSendPanel
            kind="estimate"
            refId={id}
            subject={mail.subject}
            body={mail.body}
            makeAttachment={() =>
              renderQuotePdf({
                customerName,
                expiryLabel: form.expiryText.trim() || formatDateJa(form.validUntil),
                total: preview.totals.total,
                estimateNo: form.estimateNo,
                issueDateLabel: formatDateJa(form.issueDate),
                companyName: branchProfile(settings.branches, form.branchKey).companyName,
                companyLines: branchProfile(settings.branches, form.branchKey).lines,
                rows: form.lines
                  .filter((line) => line.itemName.trim())
                  .map((line) => ({
                    rowType: line.rowType,
                    name: line.itemName,
                    quantityLabel: line.rowType === "item" ? formatQuantityLabel(parseDecimal(line.quantity) ?? 0, line.unit) : "",
                    priceLabel: line.rowType === "item" ? formatSheetNumber(parseYen(line.unitPrice) ?? 0) : "",
                    amountLabel: line.rowType === "item" ? formatSheetNumber(lineAmount(parseDecimal(line.quantity) ?? 0, parseYen(line.unitPrice) ?? 0)) : "",
                  })),
                gross: preview.totals.gross,
                discount: preview.totals.discount,
                net: preview.totals.subtotal,
                tax: preview.totals.tax,
                taxPercentLabel: `${form.taxPercent || "10"}％`,
                notes: form.notes,
                notesRed: form.cost.notesRed,
              }).then((bytes) => ({ filename: `${form.estimateNo || "estimate"}.pdf`, bytes }))
            }
          />
          <div className="row-actions">
            <button className="btn" type="button" onClick={() => void copyMail()}>
              件名と本文をコピー
            </button>
            <button className="btn quiet" type="button" onClick={() => setShowMail(false)}>
              閉じる
            </button>
          </div>
          {copied ? <Banner tone="ok">{copied}</Banner> : null}
        </section>
      ) : null}

      {id ? (
        <div className="row-actions">
          <button className="btn quiet" type="button" disabled={saving} onClick={() => void duplicate()}>
            過去の見積りをベースに下書きを作る
          </button>
          <button className="btn quiet" type="button" onClick={() => navigate("/estimates")}>
            一覧へ戻る
          </button>
        </div>
      ) : (
        <button className="btn quiet" type="button" onClick={() => navigate("/estimates")}>
          一覧へ戻る
        </button>
      )}
    </form>
  );
}
