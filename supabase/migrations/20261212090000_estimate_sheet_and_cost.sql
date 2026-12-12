-- 見積書の行種、調整値引、拠点、原価計算を足す。既存の明細は商品行のまま。

alter table public.estimate_items
  add column if not exists row_type text not null default 'item';

alter table public.estimate_items
  drop constraint if exists estimate_items_row_type_check;

alter table public.estimate_items
  add constraint estimate_items_row_type_check
  check (row_type in ('item', 'heading', 'section', 'note'));

comment on column public.estimate_items.row_type is '行の種類。item=商品、heading=見出し、section=区分、note=注記';

alter table public.estimates
  add column if not exists discount_amount numeric(14, 0) not null default 0,
  add column if not exists branch_key text not null default 'shimane',
  add column if not exists expiry_text text,
  add column if not exists cost_sheet jsonb not null default '{}'::jsonb;

alter table public.estimates
  drop constraint if exists estimates_discount_non_negative;

alter table public.estimates
  add constraint estimates_discount_non_negative check (discount_amount >= 0);

comment on column public.estimates.discount_amount is '調整値引（税抜・正の数）';
comment on column public.estimates.branch_key is '見積書に出す拠点。shimane=島根本社、miyagi=宮城営業所';
comment on column public.estimates.expiry_text is '有効期限の表示文。空なら有効期限の日付を使う';
comment on column public.estimates.cost_sheet is '社内用の原価計算。印刷には出さない';

alter table public.company_settings
  add column if not exists branches jsonb not null default '{}'::jsonb;

comment on column public.company_settings.branches is '見積書の拠点ごとの社名と住所。shimane と miyagi';
