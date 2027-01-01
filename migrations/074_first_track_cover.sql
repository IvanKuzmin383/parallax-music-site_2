UPDATE articles
SET hero_image = '/blog/artist-guides/kak-vypustit-pervyy-trek-na-muzykalnyh-ploschadkah.webp',
    og_image = '/blog/artist-guides/kak-vypustit-pervyy-trek-na-muzykalnyh-ploschadkah.webp'
WHERE slug = 'kak-vypustit-pervyy-trek-na-muzykalnyh-ploschadkah'
  AND (
    (
      hero_image = '/api/blog-covers/60e09d43-c029-41fd-b42b-f80ed84d3708.png'
      AND og_image = '/api/blog-covers/ecdc7fbe-eb94-41ad-8b33-ab60766b5be7.jpg'
    )
    OR (
      COALESCE(NULLIF(hero_image, ''), og_image) = '/api/blog-covers/60e09d43-c029-41fd-b42b-f80ed84d3708.png'
      AND COALESCE(NULLIF(og_image, ''), hero_image) = '/api/blog-covers/60e09d43-c029-41fd-b42b-f80ed84d3708.png'
    )
  );
