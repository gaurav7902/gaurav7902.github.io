import {$} from "./utils.js";

const clock = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
});

function initViewCounter() {
    if (
        !["https://thegorav.xyz", "https://gaurav7902.github.io"].includes(
            location.origin,
        )
    )
        return;
    const badge = $(".hero-views");
    const image = $("img", badge);
    badge.style.visibility = "hidden";
    badge.hidden = false;
    image.addEventListener(
        "load",
        () => {
            badge.style.visibility = "";
        },
        {once: true},
    );
    image.addEventListener(
        "error",
        () => {
            badge.hidden = true;
        },
        {once: true},
    );
    image.src = image.dataset.src;
}

export function initHero() {
    initViewCounter();
    const time = $("#local-time");
    const value = $("strong", time);
    let timer;

    function update() {
        value.textContent = clock.format(new Date());
    }

    function sync() {
        clearInterval(timer);
        if (!document.hidden) {
            update();
            timer = setInterval(update, 1000);
        }
    }

    sync();
    time.hidden = false;
    document.addEventListener("visibilitychange", sync);
}
