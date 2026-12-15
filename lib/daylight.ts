// Day or night by the phone's clock. Kept free of React so the root layout can inline the script.
// shortcut: day is a fixed 06:30–18:30, not real sunrise/sunset; switch to a sun calculation if it feels off in summer or winter.
export const DAY_START = 6.5, DAY_END = 18.5;
const NIGHT_BG = '#141B2D', DAY_BG = '#F4F6F7';

export function isNight(d = new Date()) {
  const h = d.getHours() + d.getMinutes() / 60;
  return h < DAY_START || h >= DAY_END;
}

export function applyDaylight(night: boolean) {
  document.documentElement.classList.toggle('night', night);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', night ? NIGHT_BG : DAY_BG);
}

/** Runs inline before first paint, so the page never flashes the wrong sky. Same rule as isNight. */
export const DAYLIGHT_SCRIPT = `(function(){var d=new Date(),h=d.getHours()+d.getMinutes()/60,n=h<${DAY_START}||h>=${DAY_END};document.documentElement.classList.toggle('night',n);var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute('content',n?'${NIGHT_BG}':'${DAY_BG}');})()`;
