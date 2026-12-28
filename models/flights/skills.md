# Flights analysis

Use left joins for missing dimension values. Match weather at origin and the exact hour. Use separate airport aliases for origin and destination. Use flights.year, month and day as numbers for every date filter and period. time_hour is in UTC, hours apart from the local flight date, so use it only to match weather. Use airline names from airlines. Do not infer cancellation causes.

Explain material assumptions briefly. Ask one focused clarification for competing interpretations that change the result and have no default. Use only observed periods. Never extrapolate absent years.
