# Home dashboard

A personal, unofficial Home Assistant home screen: a dark, animated sky that follows `sun.sun`, plant tiles with expressive faces, and Raspberry Pi health with green/amber/red status and history graphs. It runs as a same-origin [custom panel](https://www.home-assistant.io/integrations/panel_custom/) inside the web and Companion clients. Home Assistant owns the session, sidebar, more-info dialogs, native pages and notifications. No build tools run on the host.

## Build

From this folder on Node 24, run `npm ci`, `npm test`, then `npm run build`. This small build uses Lit and the fork's event helper.

Copy `dist/home-dashboard.js` to a new versioned filename under `www` in your Home Assistant configuration directory. Keep secrets out of this publicly served file. Add this entry to the existing panel list, or create the list if needed.

```yaml
panel_custom:
  - name: home-dashboard
    sidebar_title: Home
    sidebar_icon: mdi:home-variant-outline
    url_path: dashboard
    module_url: /local/home-dashboard-v1.js
    config:
      plants:
        - key: fern
          name: Fern
```

Avoid `url_path: home`; Home Assistant already uses it. Validate the configuration before restarting Core. Open `/dashboard` and check the sidebar, metrics and native dialogs. Choose **More → Make this my default dashboard** to update just your own account. The native Profile picker can switch back to an existing dashboard. To uninstall, switch back first, remove this entry, validate, restart Core, then remove the module.

## Data and navigation

- The plant key identifies `sensor.<key>_status`, `_soil_moisture`, `_battery` and `_wifi_signal`. Matching status and soil sensor pairs are also discovered automatically. Status is categorical. Check the per-device update time before acting on a reading.
- The watering row reads `automation.plant_watering_alerts`. Adding a tile does not configure notifications.
- CPU, RAM, disk usage and CPU temperature come from the System Monitor entities in `src/model.ts`. The power row uses `binary_sensor.raspberry_pi_power_status`. Missing values stay unknown. Tap a metric to open Home Assistant's own more-info dialog.
- The Pi page draws its graphs from the recorder: raw history for the 1, 6 and 24 hour ranges and hourly statistics for 7 days. History loads only while that page is open and refreshes every two minutes. Drag across a graph to read individual values. The chosen range is remembered per device.
- The home page title is your Home Assistant location name.
- Direct links include `/dashboard/plants`, `/dashboard/plants/fern`, `/dashboard/pi` and `/dashboard/more`. Plant details use the same key as the configuration. Navigation uses the host panel's router with a regular URL fallback.
- Keep instance-specific configuration and credentials outside this repository. The standalone build uses its own English catalog in `src/translations`.
