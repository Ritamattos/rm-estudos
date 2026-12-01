// Aba "Gestão" (menu lateral da aba Dados, abaixo de Criativos).
// Lê a planilha pelo mesmo hook da aba Dados (sem alterá-lo) e guarda os
// dados novos nas tabelas gestao_* do Supabase (migration 024).
import { useCallback, useMemo } from 'react'
import { useFinancialStore } from '../../hooks/useFinancialStore'
import { useGestaoStore } from '../../hooks/useGestaoStore'
import { semanasDaOferta } from '../../lib/gestaoSemanas'
import GestaoView from './GestaoView'

export default function GestaoSection({ user }) {
  const fin = useFinancialStore(user)
  const store = useGestaoStore(user)
  const semanas = useCallback(key => semanasDaOferta(user.id, key), [user.id])
  const ges = useMemo(() => ({ ...store, semanas }), [store, semanas])
  return <GestaoView fin={fin} ges={ges} user={user} />
}
