import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Banner } from "../components/ui.tsx";
import { toMessage } from "../lib/errors.ts";
import { addDaysISO, formatDateJa, resolveDayParam, weekdayJa } from "../lib/money.ts";
import { listDay, type DayBoard, type DayItem } from "../lib/portalApi.ts";

const EMPTY: DayBoard = { surveys: [], jobs: [], trips: [], orders: [], dues: [], others: [] };

export function DayPage() {
  const { date: param } = useParams();
  const navigate = useNavigate();
  const date = resolveDayParam(param);
  const [board, setBoard] = useState<DayBoard>(EMPTY);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (param !== date) {
      navigate(`/day/${date}`, { replace: true });
    }
  }, [param, date, navigate]);

  useEffect(() => {
    if (param !== date) return;
    let active = true;
    setLoading(true);
    setError("");
    void listDay(date)
      .then((next) => {
        if (active) setBoard(next);
      })
      .catch((caught: unknown) => {
        if (active) setError(toMessage(caught));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [param, date]);

  const sections = [
    ["現地調査", board.surveys],
    ["工程", board.jobs],
    ["出張", board.trips],
    ["受注", board.orders],
    ["期限", board.dues],
    ["その他", board.others],
  ] as const;
  const empty = sections.every(([, rows]) => rows.length === 0);

  return (
    <div className="stack">
      <div className="day-head">
        <h1>
          {formatDateJa(date)}（{weekdayJa(date)}）
        </h1>
        <div className="row-actions">
          <button className="btn quiet" type="button" onClick={() => navigate(`/day/${addDaysISO(date, -1)}`)}>
            前日
          </button>
          <button className="btn quiet" type="button" onClick={() => navigate(`/day/${addDaysISO(date, 1)}`)}>
            翌日
          </button>
          <label className="field day-date">
            <span>日付</span>
            <input type="date" value={date} onChange={(event) => navigate(`/day/${resolveDayParam(event.target.value)}`)} />
          </label>
        </div>
      </div>
      <p className="lead">この日の予定を見るだけです。各行から詳細を開けます。ここでは保存しません。</p>
      {error ? <Banner tone="error">{error}</Banner> : null}
      {loading ? <p className="fine">読み込み中…</p> : null}
      {!loading && empty ? <Banner>この日のポータルの予定はありません</Banner> : null}
      {sections.map(([label, rows]) =>
        rows.length === 0 ? null : (
          <section className="stack" key={label}>
            <h2>{label}</h2>
            {rows.map((row) => (
              <DayRow key={`${label}-${row.id}`} row={row} />
            ))}
          </section>
        ),
      )}
    </div>
  );
}

function DayRow({ row }: { row: DayItem }) {
  return (
    <Link className="card day-row" to={row.href}>
      <strong>{row.title}</strong>
      {row.lines.length > 0 ? <p className="meta">{row.lines.join(" ／ ")}</p> : null}
    </Link>
  );
}
