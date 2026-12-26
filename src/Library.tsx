import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight, BookOpen, Clock3, GitBranch, Play, RotateCcw } from 'lucide-react'
import { categories, samples, openSample, type Sample } from './catalog'
import { validate, type Save } from './save'
import './library.css'

// Vite fingerprints the originals. Opening the catalog loads only the small
// in-game previews. Fetch a full simulation when the player chooses it.
const saves = import.meta.glob<string>('../docs/v*.json', {
  eager: true,
  query: '?url&no-inline',
  import: 'default',
})
const images = import.meta.glob<string>('./previews/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
})
const cover = (sample: Sample) => images['./previews/' + sample[0] + '.webp']
export function Library({ close, open }: { close: () => void; open: (s: Save) => void }) {
  const [category, filter] = useState<(typeof categories)[number]>('全部')
  const [chosen, choose] = useState<Sample>()
  const [save, ready] = useState<Save>()
  const [failed, fail] = useState(false)
  const lastSample = useRef<string>('')
  const root = useRef<HTMLDivElement>(null)
  const [attempt, retry] = useState(0)
  const items = samples.filter(([, group]) => category === '全部' || categories[group] === category)
  function back() {
    if (chosen) {
      choose(undefined)
      ready(undefined)
      fail(false)
    } else close()
  }
  useEffect(() => {
    if (!chosen && lastSample.current) {
      root.current
        ?.querySelector<HTMLButtonElement>('[data-sample="' + lastSample.current + '"]')
        ?.focus()
      lastSample.current = ''
    } else root.current?.querySelector('button')?.focus()
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        back()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [chosen])
  useEffect(() => {
    if (!chosen) return
    const request = new AbortController()
    fail(false)
    fetch(saves['../docs/' + chosen[0] + '.json'], { signal: request.signal })
      .then((res) => {
        if (!res.ok) throw Error('实验读取失败')
        return res.json()
      })
      .then((data) => {
        if (!request.signal.aborted) ready(validate(data))
      })
      .catch(() => {
        if (!request.signal.aborted) fail(true)
      })
    return () => request.abort()
  }, [chosen, attempt])
  const book = save?.journal,
    marks = book?.current.marks ?? []
  return (
    <div className="library" role="dialog" aria-label="实验库" ref={root}>
      <div className="library-shelf">
        <div className="library-bar">
          <button onClick={back}>
            <ArrowLeft />
            {chosen ? '全部实验' : '返回沙盒'}
          </button>
          <div>
            <BookOpen /> 实验库
          </div>
          <small>星轨沙盒　v{__VERSION__}</small>
        </div>
        {chosen ? (
          <div className="feature">
            <img src={cover(chosen)} alt={chosen[2] + '实景'} />
            <div>
              <small>{categories[chosen[1]]}</small>
              <h1>{chosen[2]}</h1>
              <p>{chosen[3]}</p>
              {failed ? (
                <>
                  <p role="alert">实验文件暂时无法读取，当前宇宙已保留。</p>
                  <button onClick={() => retry(attempt + 1)}>
                    <RotateCcw />
                    重试
                  </button>
                </>
              ) : save ? (
                <>
                  {book && book.others.length > 0 && (
                    <p className="branch-tip">
                      <GitBranch />
                      {book.others.length + 1} 条分支，进入后按 B 选择「分支对比」。
                    </p>
                  )}
                  <button className="primary wide" onClick={() => open(openSample(save))}>
                    <Play />
                    进入实验
                  </button>
                  {marks.length > 0 && (
                    <>
                      <h4>从快照重放</h4>
                      {marks.map((mark, i) => (
                        <button
                          className="sample-mark"
                          key={i}
                          onClick={() => open(openSample(save, i))}
                        >
                          <Clock3 />
                          {mark.label}
                          <ArrowUpRight />
                        </button>
                      ))}
                    </>
                  )}
                  <small>进入时暂停。可随时编辑并另存为自己的宇宙。</small>
                </>
              ) : (
                <p role="status">正在读取实验…</p>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="library-filters">
              {categories.map((name) => (
                <button key={name} aria-pressed={category === name} onClick={() => filter(name)}>
                  {name}
                </button>
              ))}
              <small>{items.length} 个实验</small>
            </div>
            <div className="sample-grid">
              {items.map((item) => (
                <button
                  key={item[0]}
                  aria-label={item[2]}
                  data-sample={item[0]}
                  onClick={() => {
                    lastSample.current = item[0]
                    choose(item)
                    root.current?.scrollTo?.(0, 0)
                  }}
                >
                  <img src={cover(item)} alt="" loading="lazy" />
                  <div>
                    <b>
                      {item[2]}
                      <ArrowUpRight />
                    </b>
                    <small>{item[3]}</small>
                  </div>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
