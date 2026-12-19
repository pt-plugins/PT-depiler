/**
 * 一份最小 DOM 打桩。
 *
 * 站点定义与社交实体链路上都有依赖（如 `sizzle`）在**模块顶层**就摸 DOM
 * （`setDocument()` 里要 `document.createElement`），而构建期索引生成器跑在 Node 里。
 * 桩必须「看起来像 document」（`nodeType === 9` 且有 `documentElement`），
 * 否则 sizzle 会早退，后面 `assert()` 里再摸 `document` 就炸。
 *
 * ⚠️ 只补 Node 上**不存在**的键，并在用完立刻删掉：Vite 自己也在同一个进程里跑，
 * 不能让 `window` / `document` 在整个构建期间一直存在 —— 有些库靠
 * `typeof window !== "undefined"` 选分支，留着会把构建带偏。
 */
export function installBrowserStubs(): () => void {
  const noop = () => {};
  const createElement = (tag = "div") => {
    const node: Record<string, unknown> = {
      nodeType: 1,
      nodeName: tag.toUpperCase(),
      tagName: tag.toUpperCase(),
      style: {},
      dataset: {},
      attributes: {},
      childNodes: [],
      parentNode: null,
      innerHTML: "",
      setAttribute: noop,
      removeAttribute: noop,
      getAttribute: () => null,
      hasAttribute: () => false,
      appendChild: (child: Record<string, unknown>) => (child.parentNode = node),
      removeChild: noop,
      insertBefore: noop,
      cloneNode: () => createElement(tag),
      compareDocumentPosition: () => 0,
      contains: () => false,
      getElementsByTagName: () => [],
      getElementsByClassName: () => [],
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: noop,
      removeEventListener: noop,
      matches: () => false,
      getBoundingClientRect: () => ({ top: 0, left: 0, width: 0, height: 0 }),
    };
    return node;
  };

  const htmlElement = createElement("html");
  const documentStub: Record<string, unknown> = {
    ...createElement("#document"),
    nodeType: 9,
    documentElement: htmlElement,
    head: htmlElement,
    body: createElement("body"),
    createElement,
    createElementNS: (_ns: string, tag: string) => createElement(tag),
    createTextNode: (text: string) => ({ nodeType: 3, textContent: text, parentNode: null }),
    createDocumentFragment: () => createElement("#fragment"),
    getElementsByTagName: () => [],
  };
  documentStub.implementation = { createHTMLDocument: () => documentStub };

  const addedKeys: string[] = [];
  const stub = (key: string, value: unknown) => {
    if (key in globalThis) return; // navigator 之类 Node 自带的就别动
    addedKeys.push(key);
    (globalThis as Record<string, unknown>)[key] = value;
  };

  stub("window", globalThis);
  stub("self", globalThis);
  stub("document", documentStub);
  stub("location", {
    href: "chrome-extension://site-index-gen/index.html",
    origin: "chrome-extension://site-index-gen",
  });
  stub("localStorage", { getItem: () => null, setItem: noop, removeItem: noop });
  stub("matchMedia", () => ({ matches: false, addEventListener: noop, removeEventListener: noop }));

  return () => {
    for (const key of addedKeys) delete (globalThis as Record<string, unknown>)[key];
  };
}
