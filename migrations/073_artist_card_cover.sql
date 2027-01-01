UPDATE articles
SET hero_image = '/blog/artist-guides/kak-sozdat-kartochku-artista-v-yandeks-muzyke-i-drugih-servisah.webp',
    og_image = '/blog/artist-guides/kak-sozdat-kartochku-artista-v-yandeks-muzyke-i-drugih-servisah.webp'
WHERE slug = 'kak-sozdat-kartochku-artista-v-yandeks-muzyke-i-drugih-servisah'
  AND (
    (hero_image = '/marketing/home-atmospheric/01-hero-musician.webp' AND og_image = hero_image)
    OR (
      hero_image = '/api/blog-covers/2aba1d06-ef2a-4b6c-ba6b-5c6749417f31.png'
      AND og_image = '/api/blog-covers/23252ccd-1af4-4f17-9e1b-5398e11c69f5.png'
    )
    OR (
      COALESCE(NULLIF(hero_image, ''), og_image) = '/api/blog-covers/2aba1d06-ef2a-4b6c-ba6b-5c6749417f31.png'
      AND COALESCE(NULLIF(og_image, ''), hero_image) = '/api/blog-covers/2aba1d06-ef2a-4b6c-ba6b-5c6749417f31.png'
    )
  );
