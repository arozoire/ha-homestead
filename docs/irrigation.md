# Automatic irrigation with HA Homestead

**Homestead works out how much water, Home Assistant or your irrigation controller does the watering.** Homestead never opens or closes a valve: if something goes wrong with a valve open, what stops the water must be as close to the valve as possible.

It adds no entities for this. Your automation calls one action, `homestead.water_advice`, at the time you choose, and gets the answer back.

## What it calculates

1. **Missing water (mm)**: evaporation minus rain over the last 7 days, minus the water given. 1 mm = 1 litre per m².
   - Both come from Open-Meteo. With a **rain gauge** chosen in the integration options, the rain it measured replaces Open-Meteo's, day by day; days it did not record almost whole stay with Open-Meteo.
   - A watering with known litres (flow meter, or the valve's minutes at a known rate) takes off just that water.
   - A watering without a figure counts as a full one: the count starts again.
2. **Litres** = missing mm × area × *Water needed %*.
   - The area comes from the zone drawn on the map. If all the plants are in drawn beds, only those beds count, not the paths. Beds with a valve of their own are left out of the zone above and get their own figures.
3. **Minutes** = litres ÷ litres per minute.
   - With a flow meter, the rate is learned: the median of the last 5 measured runs of at least 2 minutes.
   - Without one, write it in the zone card (*🚰 Valve → Water per minute here*). Time how long a 10-litre can takes to fill: 30 seconds = 20 l/min.

### Where to put a soil moisture sensor

| Where you choose it | What it does |
|---|---|
| The card of a zone you water | Decides whether that zone needs water, and can suggest its percent. **Best place, also if you have only one** |
| The card of a zone with other zones inside | Decides for all the zones inside without a sensor of their own. The sensor must be in soil that gets the same water |
| The integration options | Only recorded with the diary weather, no effect on watering |

Do not use one in soil that is never watered: it stays dry and asks for water every day. To confirm the rain, use a rain gauge.

A soil moisture sensor of the zone decides **whether** to water (below 25 % yes, above 35 % no), but cannot tell how many litres. If it says dry while the sums say nothing is missing, the advice is a small watering (8 mm), once a day.

The figures are an estimate: evaporation is that of a lawn in full growth. **Water needed %** corrects it for each zone (empty = 100): lower it if the plants get too much, for example with drip, which wets only part of the soil; raise it if they stay thirsty. Change it a little at a time and watch the plants, or a moisture sensor.

### The percent suggested by a soil moisture sensor

With a soil moisture sensor chosen **on the zone itself** and known litres, Homestead can work the percent out. If after two weeks or more the soil is as wet as at the start, the water given is the water the zone used: given ÷ (evaporation − rain) = the percent. Only the change matters, so a sensor that reads too high or too low is fine.

The zone card then shows *💡 This zone seems to need 60 %* with the figures and a button. It never changes by itself. It says nothing when it cannot tell: litres not known for every watering, fewer than 3 waterings, a lot of rain, or soil often above 35 % (extra water would drain away unseen).

## The action

`homestead.water_advice`, with `zone` = name or id of the zone. Without `zone` it returns all of them in `zones`.

| Field | Content |
|---|---|
| `water` | `true` = water now |
| `litres` | Litres to give (empty if the zone is not drawn). Also filled when `water` is false: always check `water` first |
| `minutes` | How long to keep the valve open (empty if the rate is not known) |
| `meter_target` | Reading of the zone's flow meter at which to stop, in the meter's own unit (only for a meter that counts a total volume) |
| `reason` | `deficit`, `low_deficit`, `soil_dry`, `soil_wet`, `rain_coming` (5 mm or more by tomorrow), `hose_elsewhere` (the hose of a shared valve is in another zone), `no_balance` (nothing to work with: no plants, greenhouse, rain only, no weather data) |
| `deficit_mm`, `area_m2`, `percent`, `litres_per_minute` | The figures behind it |
| `soil_moisture`, `last_watering`, `valve_entity`, `flow_entity`, `zone_id`, `name` | The zone |

Conditions such as "after 23:00" or "below 26 °C" go in the automation. If the valve and meter are set in the zone card, Homestead logs the run in the diary by itself, and the next advice takes it into account.

## With a flow meter

```yaml
alias: Water the vegetable garden
mode: single
triggers:
  - trigger: time
    at: "23:00:00"
conditions:
  - condition: numeric_state
    entity_id: sensor.outdoor_temperature
    below: 26
actions:
  - action: homestead.water_advice
    data:
      zone: Vegetable garden
    response_variable: advice
  - if: "{{ advice.water and advice.meter_target is not none }}"
    then:
      - action: valve.open_valve
        target:
          entity_id: valve.vegetable_garden
      - wait_template: "{{ states('sensor.water_meter') | float(0) >= advice.meter_target }}"
        timeout: "01:00:00"
      - action: valve.close_valve
        target:
          entity_id: valve.vegetable_garden
```

The valve closes after an hour in any case, even if the meter stops answering.

## Without a flow meter

```yaml
alias: Water the vegetable garden by time
mode: single
triggers:
  - trigger: time
    at: "23:00:00"
actions:
  - action: homestead.water_advice
    data:
      zone: Vegetable garden
    response_variable: advice
  - if: "{{ advice.water and advice.minutes is not none }}"
    then:
      - action: valve.open_valve
        target:
          entity_id: valve.vegetable_garden
      - delay:
          minutes: "{{ [advice.minutes, 60] | min }}"
      - action: valve.close_valve
        target:
          entity_id: valve.vegetable_garden
```

## With a controller that stops by itself

The safest way: Home Assistant sends the litres, the controller opens the valve, measures and closes, even if Home Assistant restarts meanwhile. Here the controller has a `number` for the litres and a `switch` that starts the run; use the entities of yours, and `advice.minutes` if it counts time.

```yaml
alias: Send the litres to the controller
mode: single
triggers:
  - trigger: time
    at: "23:00:00"
actions:
  - action: homestead.water_advice
    data:
      zone: Vegetable garden
    response_variable: advice
  - if: "{{ advice.water and advice.litres is not none }}"
    then:
      - action: number.set_value
        target:
          entity_id: number.vegetable_garden_litres
        data:
          value: "{{ advice.litres | round(0) }}"
      - action: switch.turn_on
        target:
          entity_id: switch.vegetable_garden
```

Keep the longest time and the largest volume set in the controller as a backup. Choose the same switch as the *Valve* of the zone, so that the run is recorded in the diary: it must go off when the water stops.

## Safety

If Home Assistant restarts while the valve is open, the automation does not go on and **nothing closes the valve**. Best first:

1. Send the litres or the minutes to a controller that stops by itself, if yours can (example above).
2. Set the longest run in the valve itself, if it has the setting (many Zigbee valves do).
3. At least close the valves when Home Assistant starts:

```yaml
alias: Close the garden valves at startup
triggers:
  - trigger: homeassistant
    event: start
actions:
  - action: valve.close_valve
    target:
      entity_id: valve.vegetable_garden
```
