-- ============================================================
-- 0023 · Ajustes de saldo
--
-- Un "ajuste" corrige el saldo de una cuenta para que coincida con la realidad
-- (homebanking, billetera, efectivo contado). Es un movimiento más, pero:
--   · el monto lleva signo: + suma al saldo, − resta;
--   · no tiene categoría, así que no cuenta como gasto ni como ingreso
--     (no entra en categorías, presupuestos ni en lo gastado del mes);
--   · no se puede hacer en tarjetas (su deuda sale de los consumos y pagos)
--     ni en las cuentas que maneja la app (grupos y deudas 1 a 1).
-- Se puede correr más de una vez.
-- ============================================================

-- 1) Nuevo tipo y monto con signo solo para ajustes.
alter table public.movimientos drop constraint if exists movimientos_tipo_check;
alter table public.movimientos add constraint movimientos_tipo_check
  check (tipo in ('gasto', 'ingreso', 'aporte', 'rescate', 'transferencia', 'ajuste'));

alter table public.movimientos drop constraint if exists movimientos_monto_check;
alter table public.movimientos add constraint movimientos_monto_check
  check (monto > 0 or (tipo = 'ajuste' and monto <> 0));

alter table public.movimientos drop constraint if exists categoria_segun_tipo;
alter table public.movimientos add constraint categoria_segun_tipo
  check ((tipo in ('transferencia', 'ajuste')) = (categoria_id is null));

-- 2) Validación: el ajuste va en una cuenta propia que no sea tarjeta, grupo ni deuda.
create or replace function public.validar_movimiento()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  cat record;
  act record;
  tipo_cuenta text;
begin
  new.actualizado_at := now();
  select c.tipo into tipo_cuenta from public.cuentas c where c.id = new.cuenta_id and c.usuario_id = new.usuario_id;
  if tipo_cuenta is null then
    raise exception 'Cuenta inválida' using errcode = '23514';
  end if;
  if new.tipo = 'ajuste' then
    if tipo_cuenta in ('tarjeta', 'grupo', 'persona') then
      raise exception 'Los ajustes de saldo no se pueden hacer en tarjetas, grupos ni deudas' using errcode = '23514';
    end if;
    if new.cuenta_destino_id is not null or new.activo_id is not null or new.cantidad is not null or new.compra_id is not null then
      raise exception 'Un ajuste de saldo solo lleva cuenta, fecha, monto y nota' using errcode = '23514';
    end if;
    return new;
  end if;
  if new.tipo = 'transferencia' then
    if not exists (select 1 from public.cuentas where id = new.cuenta_destino_id and usuario_id = new.usuario_id) then
      raise exception 'Cuenta de destino inválida' using errcode = '23514';
    end if;
    return new;
  end if;
  select usuario_id, tipo, es_divisas into cat from public.categorias where id = new.categoria_id;
  if cat is null or cat.usuario_id <> new.usuario_id then
    raise exception 'Categoría inválida' using errcode = '23514';
  end if;
  if (new.tipo = 'gasto' and cat.tipo <> 'gasto')
     or (new.tipo = 'ingreso' and cat.tipo <> 'ingreso')
     or (new.tipo in ('aporte', 'rescate') and cat.tipo <> 'inversion') then
    raise exception 'La categoría no corresponde al tipo de movimiento' using errcode = '23514';
  end if;
  if new.activo_id is not null then
    select usuario_id, categoria_id, divisa into act from public.activos where id = new.activo_id;
    if act is null or act.usuario_id <> new.usuario_id or act.categoria_id <> new.categoria_id then
      raise exception 'La subcategoría no corresponde a la categoría elegida' using errcode = '23514';
    end if;
  end if;
  if cat.es_divisas then
    if new.activo_id is null then
      raise exception 'Elegí qué moneda compraste o vendiste' using errcode = '23514';
    end if;
    if new.cantidad is null then
      raise exception 'Indicá la cantidad de moneda que compraste o vendiste' using errcode = '23514';
    end if;
    if new.moneda = act.divisa then
      raise exception 'Pagar una moneda con la misma moneda no es una inversión' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

-- 3) Saldos: el ajuste suma su monto tal cual (ya trae el signo).
create or replace function public.saldos_al(hasta date)
returns table (cuenta_id uuid, moneda text, monto numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  with desde as (
    select saldo_inicial_fecha as fecha from public.perfiles where id = (select auth.uid())
  ),
  movs as (
    select * from public.movimientos m
    where m.fecha < hasta
      and ((select fecha from desde) is null or m.fecha >= (select fecha from desde))
  ),
  partes as (
    select s.cuenta_id, s.moneda, s.monto from public.saldos_iniciales s
    union all
    select m.cuenta_id, m.moneda,
           case when m.tipo in ('ingreso', 'rescate', 'ajuste') then m.monto else -m.monto end
    from movs m
    union all
    select m.cuenta_destino_id, m.moneda, m.monto
    from movs m where m.tipo = 'transferencia'
  )
  select p.cuenta_id, p.moneda, sum(p.monto) from partes p group by p.cuenta_id, p.moneda;
$$;

revoke all on function public.saldos_al(date) from public, anon;
grant execute on function public.saldos_al(date) to authenticated;
