# Завр из Meshy: облегчение и раскраска

Исходник — плотная модель Meshy с сундуком и ключом (`Meshy_AI_Captain_Bluebeak_…_generate.glb`, 2,1 млн треугольников, без цвета; в репозиторий не кладётся).

1. `node decimate.mjs исходник.glb dec.glb 140` — упрощение до ~124 тыс. треугольников (кластеризация вершин с квадриками ошибки).
2. `node bake.mjs dec.glb ../../assets/models/zavr-meshy.glb front.bmp back.bmp left.bmp right.bmp` — раскраска проекцией референсов (BMP 24 бит; из webp: `sips -s format bmp in.webp --out out.bmp`).
   Передняя половина красится видом спереди, задняя — сзади и сбоку (боковые референсы нарисованы в другой позе).

Скелет и веса вершин строятся при загрузке в `assets/zavr-model.js` (`ZavrModel.buildZavrMeshy`).
