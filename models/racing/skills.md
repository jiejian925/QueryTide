# Racing analysis

All source fields are TEXT. Cast positions, points and durations for numeric comparisons. Use drivers.name, the usual name such as Lewis Hamilton, to show or filter a driver. fullName also holds middle names, so a usual name often does not match it. Use nationalityCountryId for driver origin, e.g. china. Use historical races.circuitType. A country hosting a race is not driver nationality. Aggregate pit stops per race and driver before joining results. Keep sprints separate. For other session tables use raceId and driverId when present, year maps to seasons.year. Avoid double counting shared drives.

Explain material assumptions briefly. Ask one focused clarification for competing interpretations that change the result and have no default. Use only observed periods. Never extrapolate absent years.
