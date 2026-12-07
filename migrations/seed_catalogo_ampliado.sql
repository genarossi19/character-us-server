-- Catálogo para CharacterUs. Ejecutar el archivo completo en PostgreSQL.
-- La comparación de nombres ignora mayúsculas y espacios al principio y al final.
-- Cada comentario de foto indica autor, licencia y ficha de Wikimedia Commons.

BEGIN;

SELECT pg_advisory_xact_lock(hashtext('characterus.seed.catalogo_ampliado'));

WITH seed_categories(name, description) AS (
  VALUES
    ('Marvel', 'Superhéroes, villanos y otros personajes del universo Marvel.'),
    ('Famosos de Argentina', 'Figuras argentinas del deporte, la cultura, la televisión y la ciencia.'),
    ('Cantantes internacionales', 'Artistas reconocidos de la música internacional.'),
    ('Actores y actrices', 'Figuras del cine y la televisión internacional.')
),
existing_categories AS (
  SELECT DISTINCT ON (seed.name) seed.name AS seed_name, category.id
  FROM seed_categories AS seed
  JOIN public.category AS category ON lower(btrim(category.name)) = lower(seed.name)
  ORDER BY seed.name, category.id
),
created_categories AS (
  INSERT INTO public.category (id, name, description, status)
  SELECT gen_random_uuid(), seed.name, seed.description, 'active'
  FROM seed_categories AS seed
  WHERE NOT EXISTS (
    SELECT 1 FROM existing_categories AS existing WHERE existing.seed_name = seed.name
  )
  RETURNING name AS seed_name, id
),
category_ids AS (
  SELECT seed_name, id FROM existing_categories
  UNION ALL
  SELECT seed_name, id FROM created_categories
),
seed_characters(category_name, name, image) AS (
  VALUES
    -- Miguel Discart · CC BY-SA 2.0 · https://commons.wikimedia.org/wiki/File:Cosplay_of_Spider-Man_at_Brussels_Comic_Con_2019_(46385757425).jpg
    ('Marvel', 'Spider-Man', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/3a/Cosplay_of_Spider-Man_at_Brussels_Comic_Con_2019_%2846385757425%29.jpg/330px-Cosplay_of_Spider-Man_at_Brussels_Comic_Con_2019_%2846385757425%29.jpg'),
    -- LostplanetKD73 · CC BY-SA 4.0 · https://commons.wikimedia.org/wiki/File:2023_NYCC_Cosplay_of_Iron_Man_02.jpg
    ('Marvel', 'Iron Man', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/84/2023_NYCC_Cosplay_of_Iron_Man_02.jpg/330px-2023_NYCC_Cosplay_of_Iron_Man_02.jpg'),
    -- Super Festivals from Ft. Lauderdale, USA · CC BY 2.0 · https://commons.wikimedia.org/wiki/File:Cosplay_of_Captain_America_at_GalaxyCon_Richmond_2020_(49666814497).jpg
    ('Marvel', 'Capitán América', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/6/6b/Cosplay_of_Captain_America_at_GalaxyCon_Richmond_2020_%2849666814497%29.jpg/330px-Cosplay_of_Captain_America_at_GalaxyCon_Richmond_2020_%2849666814497%29.jpg'),
    -- istolethetv · CC BY 2.0 · https://commons.wikimedia.org/wiki/File:Thor_(29194547237).jpg
    ('Marvel', 'Thor', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/6/6b/Thor_%2829194547237%29.jpg/330px-Thor_%2829194547237%29.jpg'),
    -- tinyfroglet · CC BY 2.0 · https://commons.wikimedia.org/wiki/File:Black_Panther_cosplay.jpg
    ('Marvel', 'Pantera Negra', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/31/Black_Panther_cosplay.jpg/330px-Black_Panther_cosplay.jpg'),
    -- Miguel Discart · CC BY-SA 2.0 · https://commons.wikimedia.org/wiki/File:Cosplay_of_Doctor_Strange_at_Brussels_Comic_Con_2019_(47248018322).jpg
    ('Marvel', 'Doctor Strange', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f4/Cosplay_of_Doctor_Strange_at_Brussels_Comic_Con_2019_%2847248018322%29.jpg/330px-Cosplay_of_Doctor_Strange_at_Brussels_Comic_Con_2019_%2847248018322%29.jpg'),
    -- Miguel Discart · CC BY-SA 2.0 · https://commons.wikimedia.org/wiki/File:Cosplay_of_Hulk_at_Brussels_Comic_Con_2019_(33424478778).jpg
    ('Marvel', 'Hulk', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/6/60/Cosplay_of_Hulk_at_Brussels_Comic_Con_2019_%2833424478778%29.jpg/330px-Cosplay_of_Hulk_at_Brussels_Comic_Con_2019_%2833424478778%29.jpg'),
    -- Clarence Risher · CC BY-SA 2.0 · https://commons.wikimedia.org/wiki/File:Wolverine_Cosplay_1.jpg
    ('Marvel', 'Wolverine', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/2/29/Wolverine_Cosplay_1.jpg/330px-Wolverine_Cosplay_1.jpg'),
    -- Romer Jed Medina · CC BY-SA 2.0 · https://commons.wikimedia.org/wiki/File:Cosplay_of_Scarlet_Witch_at_the_2021_New_York_Comic_Con_(51573366608).jpg
    ('Marvel', 'Bruja Escarlata', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/30/Cosplay_of_Scarlet_Witch_at_the_2021_New_York_Comic_Con_%2851573366608%29.jpg/330px-Cosplay_of_Scarlet_Witch_at_the_2021_New_York_Comic_Con_%2851573366608%29.jpg'),
    -- Miguel Discart · CC BY-SA 2.0 · https://commons.wikimedia.org/wiki/File:Cosplay_of_Deadpool_at_Brussels_Comic_Con_2019_(40336050283).jpg
    ('Marvel', 'Deadpool', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/34/Cosplay_of_Deadpool_at_Brussels_Comic_Con_2019_%2840336050283%29.jpg/330px-Cosplay_of_Deadpool_at_Brussels_Comic_Con_2019_%2840336050283%29.jpg'),
    -- Bryan Berlin · CC BY-SA 4.0 · https://commons.wikimedia.org/wiki/File:Leo_Messi_Argentina_v_Egypt_7_July_2026-1.jpg
    ('Famosos de Argentina', 'Lionel Messi', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c8/Leo_Messi_Argentina_v_Egypt_7_July_2026-1.jpg/330px-Leo_Messi_Argentina_v_Egypt_7_July_2026-1.jpg'),
    -- Autor desconocido · Public domain · https://commons.wikimedia.org/wiki/File:Argentina_celebrando_copa_(cropped).jpg
    ('Famosos de Argentina', 'Diego Maradona', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/4/48/Argentina_celebrando_copa_%28cropped%29.jpg/330px-Argentina_celebrando_copa_%28cropped%29.jpg'),
    -- Ministerio de Cultura de la Nación · CC BY-SA 2.0 · https://commons.wikimedia.org/wiki/File:Alejandra_Dar%C3%ADn_y_Ricardo_Dar%C3%ADn_(cropped).jpg
    ('Famosos de Argentina', 'Ricardo Darín', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/2/28/Alejandra_Dar%C3%ADn_y_Ricardo_Dar%C3%ADn_%28cropped%29.jpg/330px-Alejandra_Dar%C3%ADn_y_Ricardo_Dar%C3%ADn_%28cropped%29.jpg'),
    -- Pedro J Pacheco · CC BY-SA 4.0 · https://commons.wikimedia.org/wiki/File:Malaga_Film_Festival_2025_-_Guillermo_Francella_01.jpg
    ('Famosos de Argentina', 'Guillermo Francella', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/6/68/Malaga_Film_Festival_2025_-_Guillermo_Francella_01.jpg/330px-Malaga_Film_Festival_2025_-_Guillermo_Francella_01.jpg'),
    -- Prensa TV Pública · CC BY 2.0 · https://commons.wikimedia.org/wiki/File:Susana_Gimenez_2_(cropped).jpg
    ('Famosos de Argentina', 'Susana Giménez', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/4/49/Susana_Gimenez_2_%28cropped%29.jpg/330px-Susana_Gimenez_2_%28cropped%29.jpg'),
    -- Gobierno de la Ciudad de Buenos Aires  derivative work: Bleff · CC BY 2.0 · https://commons.wikimedia.org/wiki/File:Mirtha_Legrand_2013.jpg
    ('Famosos de Argentina', 'Mirtha Legrand', 'https://upload.wikimedia.org/wikipedia/commons/8/89/Mirtha_Legrand_2013.jpg'),
    -- Mike · CC BY-SA 2.0 · https://commons.wikimedia.org/wiki/File:Manu_Ginobili_Spurs-Magic011_(cropped).jpg
    ('Famosos de Argentina', 'Manu Ginóbili', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/33/Manu_Ginobili_Spurs-Magic011_%28cropped%29.jpg/330px-Manu_Ginobili_Spurs-Magic011_%28cropped%29.jpg'),
    -- Autor desconocido · Public domain · https://commons.wikimedia.org/wiki/File:Rene_Favaloro.JPG
    ('Famosos de Argentina', 'René Favaloro', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f5/Rene_Favaloro.JPG/330px-Rene_Favaloro.JPG'),
    -- Camilo Rueda López · CC BY-SA 3.0 · https://commons.wikimedia.org/wiki/File:Gustavo_Cerati,_Madrid,_2006.10.10_retouched.jpg
    ('Famosos de Argentina', 'Gustavo Cerati', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b5/Gustavo_Cerati%2C_Madrid%2C_2006.10.10_retouched.jpg/330px-Gustavo_Cerati%2C_Madrid%2C_2006.10.10_retouched.jpg'),
    -- Prensa TV Pública from Buenos Aires, Argentina · CC BY 2.0 · https://commons.wikimedia.org/wiki/File:Homenaje_Gustavo_Cerati_(15528982867)_(cropped).jpg
    ('Famosos de Argentina', 'Fito Páez', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/5/53/Homenaje_Gustavo_Cerati_%2815528982867%29_%28cropped%29.jpg/330px-Homenaje_Gustavo_Cerati_%2815528982867%29_%28cropped%29.jpg'),
    -- Junta de Andalucía · CC BY-SA 2.0 · https://commons.wikimedia.org/wiki/File:2023-11-16_Gala_de_los_Latin_Grammy,_03_(cropped)02.jpg
    ('Cantantes internacionales', 'Shakira', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b8/2023-11-16_Gala_de_los_Latin_Grammy%2C_03_%28cropped%2902.jpg/330px-2023-11-16_Gala_de_los_Latin_Grammy%2C_03_%28cropped%2902.jpg'),
    -- Carl Lender · CC BY-SA 3.0 · https://commons.wikimedia.org/wiki/File:Freddie_Mercury_performing_in_New_Haven,_CT,_November_1977.jpg
    ('Cantantes internacionales', 'Freddie Mercury', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/e/ef/Freddie_Mercury_performing_in_New_Haven%2C_CT%2C_November_1977.jpg/330px-Freddie_Mercury_performing_in_New_Haven%2C_CT%2C_November_1977.jpg'),
    -- iHeartRadioCA · CC BY 3.0 · https://commons.wikimedia.org/wiki/File:Taylor_Swift_at_the_2023_MTV_Video_Music_Awards_(3).png
    ('Cantantes internacionales', 'Taylor Swift', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b1/Taylor_Swift_at_the_2023_MTV_Video_Music_Awards_%283%29.png/330px-Taylor_Swift_at_the_2023_MTV_Video_Music_Awards_%283%29.png'),
    -- Raph_PH · CC BY 2.0 · https://commons.wikimedia.org/wiki/File:Beyonc%C3%A9_-_Tottenham_Hotspur_Stadium_-_1st_June_2023_(10_of_118)_(52946364598)_(best_crop).jpg
    ('Cantantes internacionales', 'Beyoncé', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b7/Beyonc%C3%A9_-_Tottenham_Hotspur_Stadium_-_1st_June_2023_%2810_of_118%29_%2852946364598%29_%28best_crop%29.jpg/330px-Beyonc%C3%A9_-_Tottenham_Hotspur_Stadium_-_1st_June_2023_%2810_of_118%29_%2852946364598%29_%28best_crop%29.jpg'),
    -- Marc E. · CC BY 2.0 · https://commons.wikimedia.org/wiki/File:Adele_2016.jpg
    ('Cantantes internacionales', 'Adele', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/7/7c/Adele_2016.jpg/330px-Adele_2016.jpg'),
    -- SIGMA · CC BY 3.0 · https://commons.wikimedia.org/wiki/File:Rihanna_Fenty_2018.png
    ('Cantantes internacionales', 'Rihanna', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c2/Rihanna_Fenty_2018.png/330px-Rihanna_Fenty_2018.png'),
    -- Toglenn · CC BY-SA 4.0 · https://commons.wikimedia.org/wiki/File:Bad_Bunny_2019_by_Glenn_Francis_(cropped).jpg
    ('Cantantes internacionales', 'Bad Bunny', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b1/Bad_Bunny_2019_by_Glenn_Francis_%28cropped%29.jpg/330px-Bad_Bunny_2019_by_Glenn_Francis_%28cropped%29.jpg'),
    -- Matthew Rolston; Distributed by Epic Records · Public domain · https://commons.wikimedia.org/wiki/File:Michael_Jackson_1983_(3x4_cropped)_(contrast).jpg
    ('Cantantes internacionales', 'Michael Jackson', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b9/Michael_Jackson_1983_%283x4_cropped%29_%28contrast%29.jpg/330px-Michael_Jackson_1983_%283x4_cropped%29_%28contrast%29.jpg'),
    -- Carlos M. Vazquez II · CC BY 2.0 · https://commons.wikimedia.org/wiki/File:Lady_Gaga_at_Joe_Biden%27s_inauguration_(cropped_5).jpg
    ('Cantantes internacionales', 'Lady Gaga', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/0/0e/Lady_Gaga_at_Joe_Biden%27s_inauguration_%28cropped_5%29.jpg/330px-Lady_Gaga_at_Joe_Biden%27s_inauguration_%28cropped_5%29.jpg'),
    -- slgckgc · CC BY 4.0 · https://commons.wikimedia.org/wiki/File:BrunoMars24KMagicWorldTourLive_(cropped).jpg
    ('Cantantes internacionales', 'Bruno Mars', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b0/BrunoMars24KMagicWorldTourLive_%28cropped%29.jpg/330px-BrunoMars24KMagicWorldTourLive_%28cropped%29.jpg'),
    -- Raph_PH · CC BY 2.0 · https://commons.wikimedia.org/wiki/File:TomHanksPrincEdw031223_(11_of_41)_(cropped).jpg
    ('Actores y actrices', 'Tom Hanks', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/39/TomHanksPrincEdw031223_%2811_of_41%29_%28cropped%29.jpg/330px-TomHanksPrincEdw031223_%2811_of_41%29_%28cropped%29.jpg'),
    -- Segolene Liger · CC BY-SA 4.0 · https://commons.wikimedia.org/wiki/File:Jackie_Chan_(3x4_cropped).jpg
    ('Actores y actrices', 'Jackie Chan', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/34/Jackie_Chan_%283x4_cropped%29.jpg/330px-Jackie_Chan_%283x4_cropped%29.jpg'),
    -- Ministry of culture, sports and Tourism- Lee Jeong-woo · CC BY-SA 4.0 · https://commons.wikimedia.org/wiki/File:Meryl_Streep-_Press_conference_for_the_film_%22The_Devil_Wears_Prada_2%22_-_55194765350_(cropped1).jpg
    ('Actores y actrices', 'Meryl Streep', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/e/e5/Meryl_Streep-_Press_conference_for_the_film_%22The_Devil_Wears_Prada_2%22_-_55194765350_%28cropped1%29.jpg/330px-Meryl_Streep-_Press_conference_for_the_film_%22The_Devil_Wears_Prada_2%22_-_55194765350_%28cropped1%29.jpg'),
    -- Gabriel Hutchinson · CC BY-SA 4.0 · https://commons.wikimedia.org/wiki/File:Keanu_Reeves_at_TIFF_2025_02_(Cropped).jpg
    ('Actores y actrices', 'Keanu Reeves', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b4/Keanu_Reeves_at_TIFF_2025_02_%28Cropped%29.jpg/330px-Keanu_Reeves_at_TIFF_2025_02_%28Cropped%29.jpg'),
    -- Raph_PH · CC BY 4.0 · https://commons.wikimedia.org/wiki/File:LeoPTABFI191125-28_(cropped).jpg
    ('Actores y actrices', 'Leonardo DiCaprio', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/2/2d/LeoPTABFI191125-28_%28cropped%29.jpg/330px-LeoPTABFI191125-28_%28cropped%29.jpg'),
    -- PhilipRomano · CC BY-SA 4.0 · https://commons.wikimedia.org/wiki/File:Zendaya-byPhilipRomano.jpg
    ('Actores y actrices', 'Zendaya', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/5/5a/Zendaya-byPhilipRomano.jpg/330px-Zendaya-byPhilipRomano.jpg'),
    -- Gabriel Hutchinson · CC BY-SA 4.0 · https://commons.wikimedia.org/wiki/File:Denzel_Washington_at_the_2025_Cannes_Film_Festival.jpg
    ('Actores y actrices', 'Denzel Washington', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/c/cc/Denzel_Washington_at_the_2025_Cannes_Film_Festival.jpg/330px-Denzel_Washington_at_the_2025_Cannes_Film_Festival.jpg'),
    -- Bryan Berlin · CC BY-SA 4.0 · https://commons.wikimedia.org/wiki/File:Pedro_Pascal_at_the_2026_New_York_Film_Festival-042.jpg
    ('Actores y actrices', 'Pedro Pascal', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/5/56/Pedro_Pascal_at_the_2026_New_York_Film_Festival-042.jpg/330px-Pedro_Pascal_at_the_2026_New_York_Film_Festival-042.jpg'),
    -- Ondine Goat · CC0 · https://commons.wikimedia.org/wiki/File:Margot_Robbie_Wuthering_Heights_premiere_(cropped).jpg
    ('Actores y actrices', 'Margot Robbie', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/9/90/Margot_Robbie_Wuthering_Heights_premiere_%28cropped%29.jpg/330px-Margot_Robbie_Wuthering_Heights_premiere_%28cropped%29.jpg'),
    -- Martin Kraft · CC BY-SA 4.0 · https://commons.wikimedia.org/wiki/File:MKr383631_Salma_Hayek_(Women_In_Motion,_Cannes_2025)_crop.jpg
    ('Actores y actrices', 'Salma Hayek', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/80/MKr383631_Salma_Hayek_%28Women_In_Motion%2C_Cannes_2025%29_crop.jpg/330px-MKr383631_Salma_Hayek_%28Women_In_Motion%2C_Cannes_2025%29_crop.jpg')
)
INSERT INTO public.character (id, category_id, name, image)
SELECT gen_random_uuid(), category.id, seed.name, seed.image
FROM seed_characters AS seed
JOIN category_ids AS category ON category.seed_name = seed.category_name
WHERE NOT EXISTS (
  SELECT 1
  FROM public.character AS existing
  WHERE existing.category_id = category.id
    AND lower(btrim(existing.name)) = lower(seed.name)
);

COMMIT;
