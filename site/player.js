/* Lesson video: a poster first, the YouTube player after a click. Remembers the position,
   counts time really spent playing, and docks in the corner while you read on. */
{
const ENOUGH = 600; // ten minutes of playing earns the credit for long courses
let api, active;

function loadApi() {
  return (api ??= new Promise((resolve, reject) => {
    if (window.YT?.Player) return resolve(window.YT);
    window.onYouTubeIframeAPIReady = () => resolve(window.YT);
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.onerror = () => reject(new Error("blocked"));
    document.head.append(s);
    setTimeout(() => reject(new Error("timeout")), 12000);
  }).catch((e) => { api = undefined; throw e; }));
}

const clock = (s) => {
  s = Math.floor(s);
  const two = (n) => String(n).padStart(2, "0"), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
};

/** on: { save(at, sec), seen(), state(playing), fail() }. from: { at, sec }. */
function mount(slot, video, from, on) {
  const stage = slot.querySelector(".stage"), host = slot.querySelector(".screen");
  const me = { yt: null, at: from.at, sec: from.sec, playing: false, dead: false, timer: 0, last: 0 };
  let credited = false, docked = false, dismissed = false;

  const dock = (want) => {
    docked = want && me.playing && !dismissed && matchMedia("(min-width: 1001px)").matches;
    stage.classList.toggle("docked", docked);
  };
  const watcher = new IntersectionObserver(([e]) => {
    me.away = !e.isIntersecting;
    if (!me.away) dismissed = false;
    dock(me.away);
  }, { threshold: 0.15 });
  watcher.observe(slot);
  slot.querySelector(".undock").addEventListener("click", () => { dismissed = true; dock(false); me.yt?.pauseVideo(); });

  const save = me.save = () => { if (me.yt) on.save(Math.floor(me.at), Math.floor(me.sec)); };
  const tick = () => {
    const now = performance.now(), passed = Math.min(2, (now - me.last) / 1000);
    me.last = now;
    me.sec += passed;
    me.at = me.yt.getCurrentTime() || me.at;
    const length = me.yt.getDuration();
    if (!credited && length && me.sec >= Math.min(ENOUGH, length * 0.8)) { credited = true; on.seen(); }
    if (Math.floor(me.sec / 5) !== Math.floor((me.sec - passed) / 5)) save();
  };
  const setPlaying = (yes) => {
    if (me.playing === yes) return;
    me.playing = yes;
    clearInterval(me.timer);
    if (yes) { me.last = performance.now(); me.timer = setInterval(tick, 1000); dock(me.away); } else save();
    on.state(yes);
  };

  me.play = async (at = me.at) => {
    if (me.yt) { me.yt.seekTo(at, true); me.yt.playVideo(); return; }
    if (me.loading) return;
    me.loading = true;
    stage.classList.add("loading");
    try {
      const YT = await loadApi();
      if (me.dead) return;
      const target = document.createElement("div");
      host.replaceChildren(target);
      const yt = new YT.Player(target, {
        host: "https://www.youtube-nocookie.com", videoId: video.id, width: "100%", height: "100%",
        playerVars: { autoplay: 1, start: Math.floor(at), playsinline: 1, rel: 0, origin: location.origin },
        events: {
          onReady: () => {
            if (me.dead) return;
            me.yt = yt;
            stage.classList.remove("loading");
            stage.classList.add("live");
            yt.getIframe().title = video.title;
            yt.playVideo();
          },
          onStateChange: (e) => { if (!me.dead && me.yt) setPlaying(e.data === 1); },
          onError: () => { if (!me.dead) { setPlaying(false); stage.classList.remove("loading"); on.fail(); } },
        },
      });
    } catch {
      if (!me.dead) { stage.classList.remove("loading"); on.fail(); }
    } finally { me.loading = false; }
  };
  me.time = () => (me.yt ? me.yt.getCurrentTime() || me.at : me.at);
  me.stop = () => {
    if (me.dead) return;
    if (me.yt) { me.at = me.time(); save(); }
    me.dead = true;
    clearInterval(me.timer);
    watcher.disconnect();
    try { me.yt?.destroy(); } catch { /* the frame is already gone */ }
  };
  active = me;
  return me;
}
addEventListener("pagehide", () => { if (active?.yt && !active.dead) active.save?.(); });

globalThis.Player = { mount, clock, current: () => active, stop: () => { active?.stop(); active = undefined; } };
}
