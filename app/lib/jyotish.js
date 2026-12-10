/* jyotish.js — small sidereal (Lahiri) chart engine for 我的占卜小屋.
   Sun & Moon: ShouXingUtil (VSOP87 / ELP series from lunar-javascript).
   Mars–Saturn: Keplerian elements with perturbations (P. Schlyter), a few arc-minutes.
   Rahu: mean lunar node. Houses: whole sign from the sidereal ascendant. */
(function (root, f) {
  if (typeof module === 'object' && module.exports) module.exports = f;
  else root.Jy = f(root.ShouXingUtil || (root.lunarLib && root.lunarLib.ShouXingUtil));
})(this, function (SX) {
  const R = Math.PI / 180, D = 180 / Math.PI;
  const n360 = x => ((x % 360) + 360) % 360;
  const sind = x => Math.sin(x * R), cosd = x => Math.cos(x * R);
  const atan2d = (y, x) => Math.atan2(y, x) * D;

  // Julian day (UT) from a UTC timestamp in ms
  const jdOf = ms => ms / 86400000 + 2440587.5;
  const deltaT = jd => SX ? SX.dtT(jd - 2451545) : 69 / 86400; // days

  // Lahiri ayanamsa: 23°51'11.8" at J2000 plus general precession (IAU 2006)
  function ayanamsa(jdTT) {
    const T = (jdTT - 2451545) / 36525;
    return 23.85709 + (5028.796195 * T + 1.1054348 * T * T) / 3600;
  }
  function obliquity(T) {
    return 23.4392911 - (46.815 * T + 0.00059 * T * T - 0.001813 * T * T * T) / 3600;
  }
  function nutLon(T) { // degrees, short series
    const om = 125.04452 - 1934.136261 * T, L = 280.4665 + 36000.7698 * T, Lp = 218.3165 + 481267.8813 * T;
    return (-17.2 * sind(om) - 1.32 * sind(2 * L) - 0.23 * sind(2 * Lp) + 0.21 * sind(2 * om)) / 3600;
  }

  // --- Schlyter orbital elements; d = days from 2000 Jan 0.0 TT
  const EL = {
    Me: d => [48.3313 + 3.24587e-5 * d, 7.0047 + 5.0e-8 * d, 29.1241 + 1.01444e-5 * d, 0.387098, 0.205635 + 5.59e-10 * d, 168.6562 + 4.0923344368 * d],
    Ve: d => [76.6799 + 2.4659e-5 * d, 3.3946 + 2.75e-8 * d, 54.8910 + 1.38374e-5 * d, 0.723330, 0.006773 - 1.302e-9 * d, 48.0052 + 1.6021302244 * d],
    Ma: d => [49.5574 + 2.11081e-5 * d, 1.8497 - 1.78e-8 * d, 286.5016 + 2.92961e-5 * d, 1.523688, 0.093405 + 2.516e-9 * d, 18.6021 + 0.5240207766 * d],
    Ju: d => [100.4542 + 2.76854e-5 * d, 1.3030 - 1.557e-7 * d, 273.8777 + 1.64505e-5 * d, 5.20256, 0.048498 + 4.469e-9 * d, 19.8950 + 0.0830853001 * d],
    Sa: d => [113.6634 + 2.38980e-5 * d, 2.4886 - 1.081e-7 * d, 339.3939 + 2.97661e-5 * d, 9.55475, 0.055546 - 9.499e-9 * d, 316.9670 + 0.0334442282 * d]
  };
  function helio(k, d) {
    const [N, i, w, a, e, M0] = EL[k](d), M = n360(M0);
    let E = M + D * e * sind(M) * (1 + e * cosd(M));
    for (let j = 0; j < 8; j++) E = E - (E - D * e * sind(E) - M) / (1 - e * cosd(E));
    const xv = a * (cosd(E) - e), yv = a * Math.sqrt(1 - e * e) * sind(E);
    const v = atan2d(yv, xv), r = Math.hypot(xv, yv);
    const xh = r * (cosd(N) * cosd(v + w) - sind(N) * sind(v + w) * cosd(i));
    const yh = r * (sind(N) * cosd(v + w) + cosd(N) * sind(v + w) * cosd(i));
    const zh = r * sind(v + w) * sind(i);
    let lon = atan2d(yh, xh), lat = atan2d(zh, Math.hypot(xh, yh));
    if (k === 'Ju' || k === 'Sa') {
      const Mj = n360(19.8950 + 0.0830853001 * d), Ms = n360(316.9670 + 0.0334442282 * d);
      if (k === 'Ju') lon += -0.332 * sind(2 * Mj - 5 * Ms - 67.6) - 0.056 * sind(2 * Mj - 2 * Ms + 21) + 0.042 * sind(3 * Mj - 5 * Ms + 21)
        - 0.036 * sind(Mj - 2 * Ms) + 0.022 * cosd(Mj - Ms) + 0.023 * sind(2 * Mj - 3 * Ms + 52) - 0.016 * sind(Mj - 5 * Ms - 69);
      else {
        lon += 0.812 * sind(2 * Mj - 5 * Ms - 67.6) - 0.229 * cosd(2 * Mj - 4 * Ms - 2) + 0.119 * sind(Mj - 2 * Ms - 3)
          + 0.046 * sind(2 * Mj - 6 * Ms - 69) + 0.014 * sind(Mj - 3 * Ms + 32);
        lat += -0.020 * cosd(2 * Mj - 4 * Ms - 2) + 0.018 * sind(2 * Mj - 6 * Ms - 49);
      }
    }
    return [r * cosd(lat) * cosd(lon), r * cosd(lat) * sind(lon), r * sind(lat)];
  }
  function sunXYZ(d) { // geocentric sun, ecliptic of date (Schlyter)
    const w = 282.9404 + 4.70935e-5 * d, e = 0.016709 - 1.151e-9 * d, M = n360(356.0470 + 0.9856002585 * d);
    const E = M + D * e * sind(M) * (1 + e * cosd(M));
    const xv = cosd(E) - e, yv = Math.sqrt(1 - e * e) * sind(E), v = atan2d(yv, xv), r = Math.hypot(xv, yv);
    return [r * cosd(v + w), r * sind(v + w), 0];
  }
  // geocentric tropical longitude (degrees, ecliptic of date) for Me..Sa, light-time corrected
  function planetLon(k, d) {
    let lt = 0, g;
    for (let j = 0; j < 2; j++) {
      const h = helio(k, d - lt), s = sunXYZ(d);
      g = [h[0] + s[0], h[1] + s[1], h[2] + s[2]];
      lt = Math.hypot(...g) * 0.0057755;
    }
    return n360(atan2d(g[1], g[0]));
  }

  // tropical apparent longitudes of the nine grahas at jd (UT)
  function tropical(jdUT) {
    const jdTT = jdUT + deltaT(jdUT), T = (jdTT - 2451545) / 36525, d = jdTT - 2451543.5;
    const nu = nutLon(T), o = {};
    o.Su = SX ? n360(SX.saLon(T, -1) * D) : n360(atan2d(sunXYZ(d)[1], sunXYZ(d)[0]) + nu - 0.0057);
    o.Mo = n360(SX.mLon(T, -1) * D + nu - 0.0002);
    ['Me', 'Ve', 'Ma', 'Ju', 'Sa'].forEach(k => o[k] = n360(planetLon(k, d) + nu));
    o.Ra = n360(125.0445479 - 1934.1362891 * T + 0.0020754 * T * T + T * T * T / 467441);
    o.Ke = n360(o.Ra + 180);
    return { o, T, jdTT, nu };
  }

  function ascendant(jdUT, lat, lon, T, nu) {
    const d0 = jdUT - 2451545;
    const gmst = n360(280.46061837 + 360.98564736629 * d0 + 0.000387933 * T * T);
    const eps = obliquity(T) + 0.00256 * cosd(125.04 - 1934.136 * T);
    const ramc = n360(gmst + nu * cosd(eps) + lon);
    return n360(atan2d(cosd(ramc), -(sind(ramc) * cosd(eps) + Math.tan(lat * R) * sind(eps))));
  }

  // full sidereal chart. ms = UTC timestamp
  function chart(ms, lat, lon) {
    const jd = jdOf(ms), t0 = tropical(jd), t1 = tropical(jd + 0.5), tm = tropical(jd - 0.5), ay = ayanamsa(t0.jdTT);
    const sp = {};
    Object.keys(t0.o).forEach(k => {
      let a = t1.o[k] - tm.o[k]; if (a > 180) a -= 360; if (a < -180) a += 360; sp[k] = a;
    });
    const g = {};
    Object.keys(t0.o).forEach(k => g[k] = { lon: n360(t0.o[k] - ay), speed: sp[k], retro: k === 'Ra' || k === 'Ke' ? true : sp[k] < 0 });
    const asc = lat == null || lon == null ? null : n360(ascendant(jd, lat, lon, t0.T, t0.nu) - ay);
    return { jd, ay, g, asc };
  }
  function moonSun(ms) { // sidereal moon & sun only (for panchanga)
    const jd = jdOf(ms), t = tropical(jd), ay = ayanamsa(t.jdTT);
    return { mo: n360(t.o.Mo - ay), su: n360(t.o.Su - ay) };
  }
  return { chart, moonSun, ayanamsa, jdOf, n360 };
});
