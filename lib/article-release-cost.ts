import type { AllowElement } from "react-markdown"

export type ReleaseGuide = {
  source: string
  title: string
  text: string
  before?: string
}

// Только материалы, где читатель уже готовит выпуск. У гайда Яндекс Музыки обе ссылки есть в CMS.
const guides = new Map<string, ReleaseGuide>([
  ["kak-zagruzit-pesnyu-v-vk", {
    source: "vk",
    title: "Сколько стоит выпуск в VK Музыке?",
    text: "Укажите число треков и дату премьеры. Сравните разовую оплату Fix и первый месяц подписки.",
    before: "У меня уже есть аудиозапись с таким названием",
  }],
  ["kak-zagruzit-muzyku-v-spotify", {
    source: "spotify",
    title: "Планируете релиз в Spotify?",
    text: "Если доставка доступна для вашего релиза, проверьте, как дата выхода и число треков повлияют на стоимость.",
    before: "Что проверить после доставки",
  }],
  ["singl-ep-ili-albom", {
    source: "release-format",
    title: "Сколько заложить на выпуск EP?",
    text: "Посчитайте все треки как один релиз. Затем введите один трек и сравните разовую оплату за EP с суммой за отдельные синглы.",
  }],
  ["razmer-oblozhki-treka", {
    source: "cover",
    title: "Обложка и трек готовы?",
    text: "Выберите дату премьеры и проверьте, хватит ли времени на выпуск без доплаты за срочность.",
  }],
  ["kak-skachat-pesnyu-iz-suno", {
    source: "suno-export",
    title: "Планируете выпустить песню из Suno?",
    text: "Если вы уже проверили права на распространение, укажите количество треков и сравните стоимость выпуска в разные даты.",
  }],
  ["kak-sdelat-mastering-treka", {
    source: "mastering",
    title: "Мастер готов к отправке?",
    text: "Сравните разовый выпуск трека по Fix и первый месяц подписки. Калькулятор учитывает выбранную дату премьеры.",
  }],
  ["mp3-v-wav-44100", {
    source: "wav",
    title: "WAV прошёл проверку?",
    text: "Укажите, сколько треков войдёт в релиз. Вы увидите стоимость выпуска и возможную доплату за выбранную дату.",
  }],
  ["skolko-lufs-dlya-striminga", {
    source: "loudness",
    title: "Выбрали финальную версию трека?",
    text: "Если мастер готов к публикации, сравните разовую оплату и подписку с учётом даты выхода.",
  }],
  ["kak-sdelat-snippet-treka", {
    source: "snippet",
    title: "Анонсируете премьеру в сниппете?",
    text: "Прежде чем указать дату в ролике, проверьте, сколько будет стоить выпуск полной версии в этот день.",
  }],
  ["kak-napisat-press-reliz-pesni", {
    source: "press-release",
    title: "Дата премьеры ещё не окончательная?",
    text: "До отправки письма сравните несколько дат выхода. Калькулятор покажет, когда можно выпустить трек без доплаты за срочность.",
    before: "Что приложить",
  }],
])

export function getReleaseGuide(slug: string) {
  return guides.get(slug)
}

export const releaseCostHref = "/distribution#release-cost"

type Root = Extract<NonNullable<Parameters<AllowElement>[2]>, { type: "root" }>
type Node = Root["children"][number]

function textOf(node: Node): string {
  if (node.type === "text") return node.value
  return node.type === "element" ? node.children.map(textOf).join("") : ""
}

// Работаем с разобранным Markdown. Пример ссылки в блоке кода не считается переходом.
export function insertReleaseAction(guide: ReleaseGuide) {
  return (tree: Root) => {
    let hasCalculator = false
    let hasPricing = false
    function visit(node: Node) {
      if (node.type !== "element") return
      if (node.tagName === "a" && typeof node.properties.href === "string") {
        const path = node.properties.href.replace(/^https?:\/\/(?:www\.)?(?:parallaxmusic\.ru|radioy\.ru)(?=\/)/i, "")
        if (/^\/distribution\/?(?:\?[^#]*)?#release-cost$/.test(path)) hasCalculator = true
        if (/^\/pricing\/?(?:[?#]|$)/.test(path)) hasPricing = true
      }
      node.children.forEach(visit)
    }
    tree.children.forEach(visit)
    if (hasCalculator) return

    const heading = (title: string) => tree.children.findIndex(node =>
      node.type === "element" && node.tagName === "h2" && textOf(node).trim() === title,
    )
    let index = guide.before ? heading(guide.before) : -1
    if (index < 0) index = heading("Читайте также")
    tree.children.splice(index < 0 ? tree.children.length : index, 0, {
      type: "element",
      tagName: "aside",
      properties: { "data-pricing": hasPricing ? "existing" : "add" },
      children: [],
    })
  }
}
