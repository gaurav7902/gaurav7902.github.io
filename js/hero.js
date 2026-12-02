import {$} from "./utils.js";

export function initHero() {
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
