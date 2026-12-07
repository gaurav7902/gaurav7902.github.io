import {$, $$, USER, esc, ago, reduced} from "./utils.js";

const SNAPSHOT = "data/github.json"; // refreshed by .github/workflows/sync-github.yml
const SELF = new Set([USER, `${USER}.github.io`]); // profile + this site
let current;
const listeners = new Set();

function summarise({user, repos, calendar}) {
    const own = repos.filter((r) => !r.fork);
    return {
        repos: own.length,
        followers: user.followers,
        stars: own.reduce((sum, r) => sum + (r.stars ?? 0), 0),
        repositories: own,
        calendar,
        recent: own
            .filter((r) => !SELF.has(r.name))
            .sort((a, b) => new Date(b.pushed_at) - new Date(a.pushed_at))
            .slice(0, 3),
    };
}

export function onGitHub(callback) {
    listeners.add(callback);
    if (current) callback(current.data, current.label);
    return () => listeners.delete(callback);
}

function publish(data, label) {
    current = {data, label};
    listeners.forEach((callback) => callback(data, label));
    render(data, label);
}

function countUp(el, to) {
    if (reduced || !Number.isFinite(to)) {
        el.textContent = to;
        return;
    }
    const start = performance.now();
    const step = (now) => {
        const t = Math.min((now - start) / 800, 1);
        el.textContent = Math.round(to * (1 - (1 - t) ** 3));
        if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
}

function render(data, label) {
    for (const key of ["repos", "followers", "stars"])
        $$(`[data-stat="${key}"]`).forEach((el) => countUp(el, data[key]));
    if (data.recent.length)
        $("#recent-repos").innerHTML = data.recent
            .map(
                (r) =>
                    `<li><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.name)}</a><small>${esc(r.language || "repo")} · ${ago(r.pushed_at)}</small></li>`,
            )
            .join("");
    $("#gh-status").textContent = label;
}

export async function initGitHub() {
    try {
        const response = await fetch(SNAPSHOT);
        if (!response.ok) throw new Error("GitHub snapshot unavailable");
        const snapshot = await response.json();
        publish(summarise(snapshot), `snapshot · ${ago(snapshot.generated)}`);
    } catch {
        $("#gh-status").textContent = "Snapshot unavailable";
    }
}
