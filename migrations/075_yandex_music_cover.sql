UPDATE articles
SET hero_image = '/blog/artist-guides/kak-vylozhit-pesnyu-v-yandeks-muzyku.webp',
    og_image = '/blog/artist-guides/kak-vylozhit-pesnyu-v-yandeks-muzyku.webp'
WHERE slug = 'kak-vylozhit-pesnyu-v-yandeks-muzyku'
  AND NULLIF(hero_image, '') IS NULL
  AND NULLIF(og_image, '') IS NULL;
