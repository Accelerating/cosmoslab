import { fork } from './journal.ts'
import { validate, type Save } from './save.ts'

export const categories = ['全部', '撞击与潮汐', '恒星与星云', '轨道实验', '行星环境'] as const
export const samples = [
  ['v0.11-accretion', 1, '黑洞吞噬恒星', '从首次捕获前开始，观察被拉长的物质如何绕过黑洞。'],
  ['v0.11-impact', 1, '高速行星撞击', '比较接触前、挤压和抛射三个时刻的温度与物质分布。'],
  ['v1.0-infall', 1, '木星坠入太阳', '假设木星从近处斜向落入太阳，观察接触点喷发与恒星表面亮纹。'],
  ['v0.7-birth', 2, '从星云到恒星', '比较三种旋转速度，观察云核坍缩和盘面形成。'],
  ['v0.12-comets', 3, '逆行的彗星', '相同的初始位置，反转轨道速度。90 天后它们相距多远？'],
  ['v0.9-climate', 4, '冰封与熔岩', '对比四种辐射条件下的气候，查看降水与表层熔岩。'],
  ['v0.10-lifecycle', 2, '超新星爆发', '从红超巨星到中子星，追踪恒星抛出的物质。'],
  ['v0.11-tides', 1, '越过潮汐极限', '对比临界距离内外的冰卫星，观察物质流如何展开。'],
  ['v0.10-orbit', 2, '恒星骤变后的轨道', '推进时间，观察中央恒星抛出外层后行星的运动。'],
  ['v0.6-clouds', 2, '冷热云团', '比较 12 K 与 240 K 的气体和尘埃云团。'],
  ['v0.5-earth', 3, '加速地球', '将地球加速后的轨道与原始轨道叠加。'],
  ['v0.8-interior', 4, '深入行星内部', '进入内部结构，比较三种温度下的熔融比例。'],
  ['v0.13-precision', 3, '地月轨道精度', '四档精度各运行一个周期，比较月球的最终位置。'],
] as const
export type Sample = (typeof samples)[number]

export function openSample(input: Save, snapshot?: number) {
  const data = validate(input)
  if (snapshot === undefined) return data
  const { journal } = data,
    mark = journal?.current.marks[snapshot]
  if (!journal || !mark) throw Error('找不到实验快照')
  const head = { world: data.world, speed: data.speed }
  const book = fork(journal, head, mark, '重放 · ' + mark.label)
  return validate({ ...data, world: structuredClone(mark.world), speed: mark.speed, journal: book })
}
