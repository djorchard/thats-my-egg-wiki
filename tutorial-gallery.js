(() => {
  const gallery = document.querySelector("#tutorial-gallery");
  const flowSelect = document.querySelector("#tutorial-flow-select");
  if (!gallery || !flowSelect) return;

  const slides = [...gallery.querySelectorAll("figure")];
  const panels = [...document.querySelectorAll("[data-tutorial-flow]")];
  const previous = gallery.querySelector("#tutorial-prev");
  const next = gallery.querySelector("#tutorial-next");
  const count = gallery.querySelector("#tutorial-count");
  const jump = gallery.querySelector("#tutorial-jump");
  const close = gallery.querySelector("#tutorial-gallery-close");
  const browse = document.querySelector("#tutorial-browse");
  const main = document.querySelector("#main");
  const sidebar = document.querySelector("#wiki-navigation, .shell > .sidebar");
  const shell = main.closest(".shell");
  const options = new Map([...jump.options].map(option => [Number(option.value), option]));
  let index = Number(jump.value);
  let opener;
  let panelHeight;
  let sidebarWidth;

  function bindResize(handle, axis, current, bounds, setSize, dragDirection) {
    let drag;
    function resize(value) {
      const [min, max] = bounds();
      const size = Math.round(Math.max(min, Math.min(max, value)));
      handle.setAttribute("aria-valuemin", min);
      handle.setAttribute("aria-valuemax", max);
      handle.setAttribute("aria-valuenow", size);
      setSize(size);
    }
    handle.addEventListener("pointerdown", event => {
      if (!event.isPrimary || event.button !== 0) return;
      drag = { id: event.pointerId, start: event[axis], size: current() };
      handle.setPointerCapture(event.pointerId);
      document.body.classList.add("tutorial-resizing");
      event.preventDefault();
    });
    handle.addEventListener("pointermove", event => {
      if (drag?.id === event.pointerId) resize(drag.size + (event[axis] - drag.start) * dragDirection);
    });
    handle.addEventListener("lostpointercapture", () => {
      drag = undefined;
      document.body.classList.remove("tutorial-resizing");
    });
    handle.addEventListener("keydown", event => {
      const keys = axis === "clientX" ? ["ArrowLeft", "ArrowRight"] : ["ArrowDown", "ArrowUp"];
      if (event.key === "Home") resize(bounds()[0]);
      else if (event.key === "End") resize(bounds()[1]);
      else if (keys.includes(event.key)) resize(current() + (event.key === keys[0] ? -24 : 24));
      else return;
      event.preventDefault();
    });
    return resize;
  }

  function positionPanel() {
    const page = main.getBoundingClientRect();
    gallery.style.left = Math.max(0, page.left) + "px";
    gallery.style.right = Math.max(0, window.innerWidth - page.right) + "px";
  }

  function panelBounds() {
    const height = window.innerHeight;
    const header = document.querySelector(".wiki-header, body > header");
    const top = header?.getBoundingClientRect().height ?? 0;
    const max = Math.max(100, Math.floor(Math.min(height * .78, height - top - 64)));
    return [Math.min(230, max, Math.floor(height * .46)), max];
  }
  const resizePanel = bindResize(
    gallery.querySelector("#tutorial-panel-resizer"), "clientY",
    () => gallery.getBoundingClientRect().height, panelBounds,
    size => {
      panelHeight = size;
      gallery.style.height = size + "px";
      document.body.style.setProperty("--tutorial-panel-height", size + "px");
    }, -1
  );

  let positionSidebarHandle = () => {};
  if (sidebar && shell) {
    sidebar.id ||= "wiki-navigation";
    const handle = document.createElement("div");
    handle.className = "tutorial-sidebar-resizer";
    handle.tabIndex = 0;
    handle.setAttribute("role", "separator");
    handle.setAttribute("aria-orientation", "vertical");
    handle.setAttribute("aria-label", "Resize Explore navigation");
    handle.setAttribute("aria-controls", sidebar.id);
    document.body.append(handle);
    const desktop = matchMedia("(min-width: 681px)");
    const sidebarBounds = () => [145, Math.min(410, Math.floor(window.innerWidth * .42))];
    const resizeSidebar = bindResize(
      handle, "clientX", () => sidebar.getBoundingClientRect().width, sidebarBounds,
      size => {
        sidebarWidth = size;
        shell.classList.add("tutorial-resized-shell");
        shell.style.setProperty("--tutorial-sidebar-width", size + "px");
        positionSidebarHandle();
        positionPanel();
      }, 1
    );
    positionSidebarHandle = () => {
      handle.hidden = !desktop.matches;
      if (!desktop.matches) return;
      const box = sidebar.getBoundingClientRect();
      const [min, max] = sidebarBounds();
      handle.style.left = box.right + "px";
      handle.style.top = Math.max(0, box.top) + "px";
      handle.setAttribute("aria-valuemin", min);
      handle.setAttribute("aria-valuemax", max);
      handle.setAttribute("aria-valuenow", Math.round(box.width));
    };
    positionSidebarHandle();
    window.addEventListener("scroll", positionSidebarHandle, { passive: true });
    window.addEventListener("resize", () => {
      if (desktop.matches && sidebarWidth !== undefined) resizeSidebar(sidebarWidth);
      positionSidebarHandle();
    });
    new ResizeObserver(() => {
      positionSidebarHandle();
      positionPanel();
    }).observe(shell);
  }

  function show(target) {
    if (!options.has(target)) return;
    slides[index].hidden = true;
    index = target;
    slides[index].hidden = false;
    jump.value = String(index);
    const option = options.get(index);
    const group = option.parentElement;
    count.textContent = ([...group.children].indexOf(option) + 1) + " of " + group.children.length;
    previous.disabled = !option.previousElementSibling;
    next.disabled = !option.nextElementSibling;
    flowSelect.value = group.dataset.flowIndex;
    for (const panel of panels) panel.hidden = panel.dataset.tutorialFlow !== flowSelect.value;
  }

  function adjacent(offset) {
    const option = options.get(index);
    const sibling = offset < 0 ? option.previousElementSibling : option.nextElementSibling;
    if (sibling) show(Number(sibling.value));
  }

  function openGallery(trigger) {
    opener = trigger;
    gallery.hidden = false;
    browse.setAttribute("aria-expanded", "true");
    document.body.classList.add("tutorial-panel-open");
    positionPanel();
    resizePanel(panelHeight ?? window.innerHeight * .5);
    if (trigger.closest("#tutorial-flows")) {
      const step = trigger.closest(".tutorial-flow-step");
      const box = step?.getBoundingClientRect();
      const header = document.querySelector(".wiki-header, body > header");
      const top = (header?.getBoundingClientRect().bottom ?? 0) + 12;
      if (box && (box.top < top || box.bottom > gallery.getBoundingClientRect().top)) {
        window.scrollBy({ top: box.top - top, behavior: "instant" });
      }
    }
    close.focus({ preventScroll: true });
  }

  function closeGallery() {
    gallery.hidden = true;
    browse.setAttribute("aria-expanded", "false");
    document.body.classList.remove("tutorial-panel-open");
    (opener?.getClientRects().length ? opener : browse).focus({ preventScroll: true });
  }

  window.addEventListener("resize", () => {
    positionPanel();
    if (!gallery.hidden) resizePanel(panelHeight);
  });
  flowSelect.addEventListener("change", () => {
    const first = jump.querySelector('[data-flow-index="' + flowSelect.value + '"] option');
    if (first) show(Number(first.value));
  });
  browse.setAttribute("aria-controls", gallery.id);
  browse.setAttribute("aria-expanded", "false");
  browse.addEventListener("click", () => openGallery(browse));
  close.addEventListener("click", closeGallery);
  previous.addEventListener("click", () => adjacent(-1));
  next.addEventListener("click", () => adjacent(1));
  jump.addEventListener("change", () => show(Number(jump.value)));
  gallery.addEventListener("keydown", event => {
    if (event.target.closest("select,[role=separator]")) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      adjacent(event.key === "ArrowRight" ? 1 : -1);
    }
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !gallery.hidden && !document.body.classList.contains("wiki-nav-open")) {
      closeGallery();
    }
  });
  document.addEventListener("click", event => {
    const link = event.target.closest("a[data-tutorial-index]");
    if (!link || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    show(Number(link.dataset.tutorialIndex));
    openGallery(link);
  }, { capture: true });
  show(index);
})();
