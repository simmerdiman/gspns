# Автобусы Нови-Сада

Простой планировщик поездок на автобусах JGSP Novi Sad: адрес → варианты маршрута → карта.

- Расписание и остановки берутся только с официального сайта [gspns.co.rs](http://www.gspns.co.rs/red-voznje/gradski)
  (`build_data.py` → `web/network.json`), каждое утро заново (GitHub Actions, `.github/workflows/pages.yml`).
- GSP публикует время только с конечных; время на остальных остановках рассчитано по расстоянию и помечено «~».
- Поиск маршрута (RAPTOR, до 3 пересадок) идёт в браузере, адреса — OpenStreetMap Nominatim, карта — OpenStreetMap.

Локально: `py -3 server.py` → http://127.0.0.1:8766
