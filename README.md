Install exact dependencies from the lockfile.

```sh
npm ci
```

Run typecheck, lint, unit tests and build.

```sh
npm run check
```

In HACS, open the menu, choose Custom repositories, add this URL with type Dashboard, download Lookback Card, reload the browser, then add the card.

```
https://github.com/lukednguyen/lookback-card
```

Without HACS, copy the built file to Home Assistant's www folder, add `/local/lookback-card.js` as a dashboard resource, then add the card from the card list.

```sh
cp dist/lookback-card.js /config/www/
```

Use the card with every optional setting, two cameras and the suspect flag.

```yaml
type: custom:lookback-card
instance_id: frigate
thumb_interval: 8
cameras:
  - camera: front_door
    name: Front door
    sub: front_door_sub
    delay: 0.5
    rec_delay: 0.5
  - camera: back_yard
    name: Back yard
    sub: back_yard_sub
    delay: 0.5
    rec_delay: 0.5
suspect:
  from_zone: yard
  without_zone: gate
  since: 1767225600
  label: Nghi trèo vào
```

Start the local preview on port 5180.

```sh
npm run dev
```
