// Publicador — dados do app. O navegador só lê/grava contas (sem token),
// posts e mídias do próprio usuário (RLS). Tudo que envolve token passa pela
// Edge Function publicador-api.
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import { BUCKET, agoraSP } from '../../../lib/publicador'

const faltaTabela = e => e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|schema cache/i.test(e.message || ''))

// Friendly text for the database trigger errors (limit, interval…).
export function msgErro(e) {
  const m = e?.message || String(e || 'Erro desconhecido.')
  return m.replace(/^.*?ERROR:\s*/i, '')
}

export async function api(acao, corpo = {}) {
  const { data, error } = await supabase.functions.invoke('publicador-api', { body: { acao, ...corpo } })
  if (error) {
    let msg = ''
    try { msg = (await error.context?.json?.())?.erro } catch { /* sem corpo */ }
    if (!msg && /Failed to send|FunctionsFetchError|404/i.test(`${error.name} ${error.message}`)) {
      msg = 'A função publicador-api não respondeu. Ela já foi publicada (deploy)? Veja o guia.'
    }
    throw new Error(msg || error.message)
  }
  if (data?.erro) throw new Error(data.erro)
  return data
}

const comLocal = p => ({ ...p, publicado_local: p.publicado_em ? agoraSP(new Date(p.publicado_em)) : null })

export function usePublicador() {
  const [contas, setContas] = useState([])
  const [posts, setPosts] = useState([])
  const [logs, setLogs] = useState([])
  const [carregando, setCarregando] = useState(true)
  const [semMigracao, setSemMigracao] = useState(false)
  const [erro, setErro] = useState('')
  const [userId, setUserId] = useState(null)

  const carregar = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser()
    setUserId(user?.id || null)
    const [c, p, l] = await Promise.all([
      supabase.from('rm_pub_contas').select('*').order('created_at'),
      supabase.from('rm_pub_posts').select('*, rm_pub_midias(*)').order('agendado_local', { ascending: true }).limit(2000),
      supabase.from('rm_pub_logs').select('*').order('criado_em', { ascending: false }).limit(60),
    ])
    if (faltaTabela(c.error) || faltaTabela(p.error)) { setSemMigracao(true); setCarregando(false); return }
    const e = c.error || p.error
    setErro(e ? msgErro(e) : '')
    setSemMigracao(false)
    setContas(c.data || [])
    setPosts((p.data || []).map(x => ({ ...comLocal(x), rm_pub_midias: (x.rm_pub_midias || []).sort((a, b) => a.ordem - b.ordem) })))
    setLogs(l.data || [])
    setCarregando(false)
  }, [])

  useEffect(() => { carregar() }, [carregar])
  // Status changes made by the robot show up without reloading.
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') carregar() }, 60_000)
    return () => clearInterval(t)
  }, [carregar])

  async function atualizarConta(id, campos) {
    const { error } = await supabase.from('rm_pub_contas').update(campos).eq('id', id)
    if (error) throw new Error(msgErro(error))
    await carregar()
  }

  // Sends one prepared file (see midia.js) to the public bucket.
  async function enviarArquivo(prep) {
    const nomeSeguro = prep.nome.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '-').slice(-60)
    const path = `${userId}/${crypto.randomUUID()}-${nomeSeguro}`
    const { error } = await supabase.storage.from(BUCKET).upload(path, prep.blob, { contentType: prep.mime, upsert: false })
    if (error) throw new Error(/Bucket not found/i.test(error.message) ? 'Bucket rm-publicador não existe: rode a migration 027.' : `Falha ao enviar "${prep.nome}": ${error.message}`)
    const { data } = supabase.storage.from(BUCKET).getPublicUrl(path)
    return { nome: prep.nome, path, url: data.publicUrl, mime: prep.mime, tamanho: prep.tamanho, largura: prep.largura || null, altura: prep.altura || null, duracao: prep.duracao ?? null, hash: prep.hash || '' }
  }

  // Creates one post. Goes in as "pausado" first, gets its media and only then
  // becomes "agendado" (so the robot never picks a post without media).
  async function criarPost({ conta_id, tipo, legenda, link, agendado_local, jitter_min, manter_midia, grupo_id, midias }) {
    const { data: post, error } = await supabase.from('rm_pub_posts').insert({
      user_id: userId, conta_id, tipo, legenda, link: link || '', agendado_local, jitter_min: jitter_min || 0,
      manter_midia: !!manter_midia, grupo_id: grupo_id || null, status: 'pausado', ultimo_erro: 'Preparando…',
    }).select('id').single()
    if (error) throw new Error(msgErro(error))
    if (midias?.length) {
      const { error: e2 } = await supabase.from('rm_pub_midias').insert(midias.map((m, i) => ({
        user_id: userId, post_id: post.id, ordem: i, nome: m.nome, path: m.path, url: m.url, mime: m.mime,
        tamanho: m.tamanho || 0, largura: m.largura, altura: m.altura, duracao: m.duracao, hash: m.hash || '',
      })))
      if (e2) { await supabase.from('rm_pub_posts').delete().eq('id', post.id); throw new Error(msgErro(e2)) }
    }
    const { error: e3 } = await supabase.from('rm_pub_posts').update({ status: 'agendado', ultimo_erro: '' }).eq('id', post.id)
    if (e3) { await supabase.from('rm_pub_posts').delete().eq('id', post.id); throw new Error(msgErro(e3)) }
    return post.id
  }

  // Edit / reschedule: trigger re-checks limits when date or account changes.
  async function editarPost(id, campos, midias) {
    const { error } = await supabase.from('rm_pub_posts').update(campos).eq('id', id)
    if (error) throw new Error(msgErro(error))
    if (midias) {
      await supabase.from('rm_pub_midias').delete().eq('post_id', id)
      if (midias.length) {
        const { error: e2 } = await supabase.from('rm_pub_midias').insert(midias.map((m, i) => ({
          user_id: userId, post_id: id, ordem: i, nome: m.nome, path: m.path, url: m.url, mime: m.mime,
          tamanho: m.tamanho || 0, largura: m.largura, altura: m.altura, duracao: m.duracao, hash: m.hash || '',
        })))
        if (e2) throw new Error(msgErro(e2))
      }
    }
  }

  async function cancelarPost(post) {
    const { error } = await supabase.from('rm_pub_posts').update({ status: 'cancelado' }).eq('id', post.id)
    if (error) throw new Error(msgErro(error))
    await apagarMidiasSoltas(post)
    await carregar()
  }

  // Deletes the post's files from the bucket when no other active post uses them.
  async function apagarMidiasSoltas(post) {
    if (post.manter_midia) return
    const paths = (post.rm_pub_midias || []).map(m => m.path).filter(Boolean)
    if (!paths.length) return
    const { data: usados } = await supabase.from('rm_pub_midias').select('path, rm_pub_posts!inner(status)')
      .in('path', paths).neq('post_id', post.id).in('rm_pub_posts.status', ['agendado', 'publicando', 'pausado', 'erro'])
    const ocupados = new Set((usados || []).map(u => u.path))
    const livres = paths.filter(p => !ocupados.has(p))
    if (livres.length) {
      await supabase.storage.from(BUCKET).remove(livres)
      await supabase.from('rm_pub_midias').update({ apagada: true }).eq('post_id', post.id).in('path', livres)
    }
  }

  return { contas, posts, logs, carregando, semMigracao, erro, userId, carregar, atualizarConta, enviarArquivo, criarPost, editarPost, cancelarPost }
}
