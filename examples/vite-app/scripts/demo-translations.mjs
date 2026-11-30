// Writes the demo translation maps in public/_generic-translation/.
//
// In a real project you never write these by hand: `generic-translation translate` scans your source,
// sends new strings to the Generic Translation API and writes the same files. This script only exists so
// the example runs without an account. Keys are hashes of the ICU source message (+ context).
import { mkdirSync, writeFileSync } from "node:fs";
import { hashSourceSync, messagesCompatible } from "@generic-translation/core";

/** [source message, context | undefined, { locale: translation }] */
const entries = [
  ["Ship your app in <0>every</0> language", undefined, {
    es: "Lanza tu app en <0>todos</0> los idiomas",
    fr: "Publiez votre app dans <0>toutes</0> les langues",
    ja: "アプリを<0>あらゆる</0>言語で届けよう",
  }],
  ["Welcome back, <0>{user}</0>! Read the <1>docs</1> to get started.", undefined, {
    es: "¡Hola de nuevo, <0>{user}</0>! Lee la <1>documentación</1> para empezar.",
    fr: "Bon retour, <0>{user}</0> ! Lisez la <1>documentation</1> pour commencer.",
    ja: "<0>{user}</0>さん、おかえりなさい。まずは<1>ドキュメント</1>をご覧ください。",
  }],
  ["You have {n, plural, =0 {no new messages} one {<0>one new message</0>} other {<1>{v0, number}</1> new messages}}.", undefined, {
    es: "Tienes {n, plural, =0 {ningún mensaje nuevo} one {<0>un mensaje nuevo</0>} other {<1>{v0, number}</1> mensajes nuevos}}.",
    fr: "Vous avez {n, plural, =0 {aucun nouveau message} one {<0>un nouveau message</0>} other {<1>{v0, number}</1> nouveaux messages}}.",
    ja: "{n, plural, =0 {新着メッセージはありません} one {新着メッセージが<0>1件</0>あります} other {新着メッセージが<1>{v0, number}件</1>あります}}。",
  }],
  ["{branch, select, pro {You are on the <0>Pro</0> plan.} other {You are on the free plan. <1>Upgrade</1> for {v0, number, ::currency/USD} a month.}}", undefined, {
    es: "{branch, select, pro {Tienes el plan <0>Pro</0>.} other {Tienes el plan gratuito. <1>Mejóralo</1> por {v0, number, ::currency/USD} al mes.}}",
    fr: "{branch, select, pro {Vous avez l''offre <0>Pro</0>.} other {Vous avez l''offre gratuite. <1>Passez à la version supérieure</1> pour {v0, number, ::currency/USD} par mois.}}",
    ja: "{branch, select, pro {<0>Pro</0>プランをご利用中です。} other {無料プランをご利用中です。月額{v0, number, ::currency/USD}で<1>アップグレード</1>できます。}}",
  }],
  ["Last deployed on {date, date, medium}.", undefined, {
    es: "Último despliegue: {date, date, medium}.",
    fr: "Dernier déploiement le {date, date, medium}.",
    ja: "最終デプロイ: {date, date, medium}",
  }],
  ["Language", "label of the language picker", { es: "Idioma", fr: "Langue", ja: "言語" }],
  ["Add message", undefined, { es: "Añadir mensaje", fr: "Ajouter un message", ja: "メッセージを追加" }],
  ["Remove message", undefined, { es: "Quitar mensaje", fr: "Retirer un message", ja: "メッセージを削除" }],
  ["Switch plan", undefined, { es: "Cambiar de plan", fr: "Changer d''offre", ja: "プランを切り替える" }],
  ["{count, plural, one {# item} other {# items}} in your cart", undefined, {
    es: "{count, plural, one {# artículo} other {# artículos}} en tu carrito",
    fr: "{count, plural, one {# article} other {# articles}} dans votre panier",
    ja: "カートに{count, plural, other {#点}}の商品があります",
  }],
  // dictionary.json
  ["Home", undefined, { es: "Inicio", fr: "Accueil", ja: "ホーム" }],
  ["Pricing", undefined, { es: "Precios", fr: "Tarifs", ja: "料金" }],
  ["Rendered in {language}", "footer; {language} is a language name", {
    es: "Mostrado en {language}",
    fr: "Affiché en {language}",
    ja: "表示言語: {language}",
  }],
];

const maps = {};
for (const [source, context, translations] of entries) {
  const hash = hashSourceSync(context ? { source, context } : { source });
  for (const [locale, translation] of Object.entries(translations)) {
    const check = messagesCompatible(source, translation);
    if (!check.ok) throw new Error(`${locale}: "${translation}" does not match "${source}": ${check.problems.join("; ")}`);
    (maps[locale] ??= {})[hash] = translation;
  }
}

const out = new URL("../public/_generic-translation/", import.meta.url);
mkdirSync(out, { recursive: true });
for (const [locale, map] of Object.entries(maps)) {
  writeFileSync(new URL(`${locale}.json`, out), JSON.stringify(map, null, 2) + "\n");
  console.log(`wrote public/_generic-translation/${locale}.json (${Object.keys(map).length} strings)`);
}
