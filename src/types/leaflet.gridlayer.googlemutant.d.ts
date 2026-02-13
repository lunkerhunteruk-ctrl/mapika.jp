declare module 'leaflet.gridlayer.googlemutant' {
  import * as L from 'leaflet';

  namespace gridLayer {
    interface GoogleMutantOptions extends L.GridLayerOptions {
      type?: 'roadmap' | 'satellite' | 'terrain' | 'hybrid';
      styles?: google.maps.MapTypeStyle[];
    }

    function googleMutant(options?: GoogleMutantOptions): L.GridLayer;
  }

  namespace L {
    namespace gridLayer {
      function googleMutant(options?: gridLayer.GoogleMutantOptions): L.GridLayer;
    }
  }
}
