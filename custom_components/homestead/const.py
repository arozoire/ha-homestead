"""Constants for HA Homestead."""

DOMAIN = "homestead"

STORAGE_KEY = f"{DOMAIN}.data"
STORAGE_VERSION = 1

SIGNAL_DATA_UPDATED = f"{DOMAIN}_data_updated"
# Same moment, with the records that changed (for the open panels)
SIGNAL_DATA_CHANGES = f"{DOMAIN}_data_changes"

# Options: sensors for the weather recorded on diary events (all optional).
CONF_TEMPERATURE = "temperature_sensor"
CONF_HUMIDITY = "humidity_sensor"
CONF_RAIN = "rain_sensor"
CONF_SOIL = "soil_moisture_sensor"
CONF_SOIL_TEMP = "soil_temperature_sensor"
CONF_SOIL_EC = "soil_ec_sensor"  # electrical conductivity (an Ecowitt WH52, for example)
CONF_PRESSURE = "pressure_sensor"  # atmospheric pressure: how far the forecast can be trusted
CONF_GUST = "gust_sensor"  # wind gusts: a strong one asks about damage
CONF_OPEN_METEO = "open_meteo"

# Options: phone reminders for planned activities.
CONF_NOTIFY = "notify_services"
CONF_NOTIFY_TIME = "notify_time"
DEFAULT_NOTIFY_TIME = "08:00:00"

# Options: weather outlook and alerts.
CONF_WEATHER_ENTITY = "weather_entity"
CONF_ALERT_NOTIFY = "alert_notify"  # off, always, tasks (only with a planned activity those days)
DEFAULT_ALERT_NOTIFY = "tasks"
CONF_HEAT_MAX = "heat_max"
CONF_HEAT_NIGHT = "heat_night"
CONF_HEAT_DAYS = "heat_days"
CONF_HEAT_EXTREME = "heat_extreme"

SIGNAL_OUTLOOK_UPDATED = f"{DOMAIN}_outlook_updated"

# Options: the HA media folder for the originals of the photo plan (a NAS, for example).
CONF_PHOTO_MEDIA = "photo_media"
CONF_UNITS = "units"  # auto (as Home Assistant), metric or imperial
