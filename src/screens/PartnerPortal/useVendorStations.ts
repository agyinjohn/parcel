import { useMemo } from "react";
import { useLocation as useStationLocations } from "../../contexts/LocationContext";
import type { VendorStation } from "./partnerData";

export const useVendorStations = () => {
    const { stations, loading, error, refreshLocations } = useStationLocations();

    const vendorStations = useMemo<VendorStation[]>(
        () => stations.map((station) => ({
            id: station.id,
            name: station.name,
            location: station.locationName || station.address || "",
        })),
        [stations],
    );

    return {
        stations: vendorStations,
        loading,
        error: error ? "Couldn't load the stations. Check your connection and tap Try again." : null,
        /** Signed in and loaded, but the company has no stations set up yet. */
        empty: !loading && !error && vendorStations.length === 0,
        retry: refreshLocations,
    };
};
