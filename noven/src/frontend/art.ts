/**
 * [设计意图] 房间天幕和创作页沿用同一套昼夜插画与问候时段。
 * 图片名称是单个资源名，不能变成请求参数。用户自己选定的天幕仍优先。
 */
import type { NovenShellLocaleKey } from './locales.ts'

/** @returns The bundled resource URL, without interpreting the file name as a query. */
export function asset(name: string): string {
  const initial = typeof document !== 'undefined' && document.documentElement.hasAttribute('data-initial-preview')
  return 'api/noven-assets?' + (initial ? 'compare=initial&' : '') + 'name=' + encodeURIComponent(name)
}

/** @returns Artwork for a greeting or the default room backdrop. */
export function skyArt(moment: HeroMoment): string {
  return asset(moment.artFile) + '&v=3'
}

type HeroArtPeriod = 'dawn' | 'day' | 'dusk' | 'night'
type HeroEnergy = 'sleepy' | 'awake'

interface HeroMoment {
  readonly art: HeroArtPeriod
  readonly artFile: string
  readonly energy: HeroEnergy
  readonly slacking: readonly [NovenShellLocaleKey, ...NovenShellLocaleKey[]]
  readonly proper: readonly [NovenShellLocaleKey, ...NovenShellLocaleKey[]]
}

/** Map local wall-clock hour (0–23) into art period, sleepy/awake energy, and greeting pools. */
export function resolveHeroMoment(hour: number): HeroMoment {
  if (hour >= 5 && hour < 9) {
    return {
      art: 'dawn',
      artFile: 'hero-dawn.png',
      energy: 'sleepy',
      slacking: ['create.greet.slack.sleepy.0', 'create.greet.slack.sleepy.1', 'create.greet.slack.night.1'],
      proper: ['create.greet.proper.dawn.0', 'create.greet.proper.dawn.1'],
    }
  }
  if (hour >= 9 && hour < 12) {
    return {
      art: 'day',
      artFile: 'hero-day.png',
      energy: 'awake',
      slacking: ['create.greet.slack.awake.0', 'create.greet.slack.awake.1', 'create.greet.slack.awake.2'],
      proper: ['create.greet.proper.morning'],
    }
  }
  if (hour >= 12 && hour < 14) {
    return {
      art: 'day',
      artFile: 'hero-day.png',
      energy: 'sleepy',
      slacking: ['create.greet.slack.sleepy.1', 'create.greet.slack.noon.0', 'create.greet.slack.sleepy.0'],
      proper: ['create.greet.proper.noon'],
    }
  }
  if (hour >= 14 && hour < 17) {
    return {
      art: 'day',
      artFile: 'hero-day.png',
      energy: 'awake',
      slacking: ['create.greet.slack.awake.0', 'create.greet.slack.awake.1', 'create.greet.slack.awake.2'],
      proper: ['create.greet.proper.afternoon'],
    }
  }
  if (hour >= 17 && hour < 20) {
    return {
      art: 'dusk',
      artFile: 'hero-dusk.png',
      energy: 'awake',
      slacking: ['create.greet.slack.awake.0', 'create.greet.slack.awake.1', 'create.greet.slack.awake.2'],
      proper: ['create.greet.proper.dusk'],
    }
  }
  if (hour >= 20 && hour < 22) {
    return {
      art: 'night',
      artFile: 'hero-night.png',
      energy: 'awake',
      slacking: ['create.greet.slack.awake.0', 'create.greet.slack.awake.1', 'create.greet.slack.awake.2'],
      proper: ['create.greet.proper.night.0', 'create.greet.proper.night.1'],
    }
  }
  return {
    art: 'night',
    artFile: 'hero-night.png',
    energy: 'sleepy',
    slacking: ['create.greet.slack.night.0', 'create.greet.slack.night.1', 'create.greet.slack.sleepy.1'],
    proper: ['create.greet.proper.night.0', 'create.greet.proper.night.1'],
  }
}
