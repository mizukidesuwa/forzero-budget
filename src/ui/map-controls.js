import { resolvePlace } from './story-visit.js';
import { bindMapNavigation } from './map-navigation.js';
import { mapNavigation } from '../data/map-navigation.js';
import { mapVenuesFor, VENUE_CATEGORY_META } from '../data/map-venues.js';
import { routeRules } from '../data/routes.js';
import { getActiveCampus, worldState } from '../core/state.js';
import { districtChaseRules } from '../data/modes.js';
import { ShadowChase } from '../race/chase.js';
import { getOnlineChaseView, getOnlineRoom } from '../online/client.js';
import { getShowMapComparison, mapCache, releaseMap, renderCampusMap, setShowMapComparison } from './minimap.js';
import { mapReplay } from '../replay/map-replay.js';
import { getCampusProvider } from '../world/registry.js';
import { mapDefinition } from '../data/maps.js';
import { buildingAt } from '../world/query.js';
import { buildCustomNetworkRoute, nearestNetworkNode } from '../world/route-builder.js';
import { resolveRouteRef } from '../world/route-resolver.js';
import { coursesByCampus } from '../world/scene-builder.js';
import { makeNetworkCourse, makeSeedCourse, networkForCampus } from '../world/seed-courses.js';
import { courseTitle, getLanguage, message, setLabel as setText, setText as setRawText, translate } from './language.js';

export function createMapControls({
  ui,
  race,
  focusStage,
  populateCoursePicker,
  selectCourse,
  updateElevationMap,
  renderMapStationExtras,
  getMapOpen,
  setMapOpen,
  getZoomMap,
  setZoomMap,
  getReady,
  canNavigateVenue,
  onNavigateVenue,
}) {
  let navigation,preview,selectedVenue=null;
  const get=id=>ui.mapScreen.querySelector('#'+id);
  const venueAction=get('mapVenueAction');
  const builder = {
    active: false,
    campus: null,
    network: null,
    waypoints: [],
    draft: null,
  };

  function currentOverlay() {
    if (getOnlineRoom()) {
      const view = getOnlineChaseView();
      return view?.snap?.active ? { hideCourse:true, chasePings:view.radarPings, district:view.district } : null;
    }
    if(preview)return {destination:preview.p};
    const chase = ShadowChase.mapOverlay();
    if (!builder.active) return chase;
    return {
      ...(chase ?? {}),
      hideCourse: true,
      routeBuilder: {
        active: true,
        network: builder.network,hover:builder.hover,
        waypoints: builder.waypoints,
        draft: builder.draft,
      },
    };
  }

  function districtMapActive() {
    const state = getOnlineRoom()?.state;
    return state?.format===districtChaseRules.format && state.phase==='race';
  }

  function redrawBigMap() {
    renderCampusMap(ui.bigMap, race, false, getZoomMap(), currentOverlay());
  }

  function recomputeDraft() {
    builder.draft = builder.active
      ? buildCustomNetworkRoute(builder.campus, builder.waypoints, builder.network)
      : null;
    refreshBuilderUi();
  }

  function resetBuilder(active = false) {
    const campus = getActiveCampus();
    const net = active ? networkForCampus(campus) : null;
    navigation?.reset();
    builder.hover=null;
    ui.mapScreen.classList.remove('fold-map');
    builder.active = Boolean(active && net);
    builder.campus = campus;
    builder.network = net;
    builder.waypoints = [];
    builder.draft = builder.active ? buildCustomNetworkRoute(campus, [], net) : null;
    refreshBuilderUi();
  }

  function refreshBuilderUi() {
    const campus = getActiveCampus();
    const supported = !mapReplay.external && !getOnlineRoom() && race.phase === 'free' && Boolean(networkForCampus(campus));
    if (ui.mapRouteBuild) {
      ui.mapRouteBuild.hidden = !supported;
      ui.mapRouteBuild.setAttribute('aria-pressed', String(builder.active));
      setText(ui.mapRouteBuild, builder.active ? '退出路线工坊' : '路线工坊');
    }
    if (ui.routeBuilderPanel) {
      ui.routeBuilderPanel.hidden = !builder.active || Boolean(mapReplay.external);
    }
    const editing=builder.active&&!mapReplay.external;
    get('mapFit').hidden=!editing;
    get('mapFold').hidden=!editing;
    get('mapLocate').hidden=Boolean(mapReplay.external);
    if (!editing || !ui.routeBuilderPanel) return;
    const folded=ui.mapScreen.classList.contains('fold-map');
    get('mapFold').setAttribute('aria-pressed',String(folded));
    setText(get('mapFold'),folded?'展开面板':'收起面板');
    get('mapFit').disabled=!builder.waypoints.length;
    const meter=get('routeMeter');
    meter.max=builder.network.maximum;
    meter.value=builder.draft?.totalLength??0;
    meter.classList.toggle('over',builder.draft?.totalLength>meter.max);

    const draft = builder.draft;
    const details = get('routeDetails');
    details.hidden = !draft?.code;
    if (details.hidden) details.open = false;
    if (ui.routeBuilderStatus) {
      if (draft?.valid) {
        const km = (draft.totalLength / 1000).toFixed(2);
        const ratio = Math.round(draft.totalLength / draft.maximum * 100);
        const type = translate(draft.preview?.loop ? '闭环' : '开放路线');
        const stops = builder.waypoints.length;
        const count = Math.max(0, (draft.preview?.gates.length ?? 2) - 2);
        const status = message`${km} / ${draft.maximum / 1000} 公里 · ${ratio}%` + '\n' +
          message`${type} · ${stops} 个选点 · ${count} 个检查点`;
        const edges = message`道路段数 ${draft.edges.length} / ${routeRules.maxEdges}`;
        setRawText(get('routeSegments'), edges);
        setRawText(ui.routeBuilderStatus, draft.edges.length >= routeRules.maxEdges * .9 ? status + '\n' + edges : status);
      } else {
        const status = draft?.formatError?.(message) ?? translate(draft?.error ?? '点选路口连成赛道');
        setRawText(ui.routeBuilderStatus, builder.waypoints.length ? status : status + '\n' + translate('放大地图可选更多路口。'));
      }
    }
    if (ui.routeBuilderCode) {
      ui.routeBuilderCode.value = draft?.code ?? '';
      ui.routeBuilderCode.hidden = !draft?.code;
    }
    if (ui.routeBuildUndo) ui.routeBuildUndo.disabled = builder.waypoints.length === 0;
    if (ui.routeBuildClear) ui.routeBuildClear.disabled = builder.waypoints.length === 0;
    if (ui.routeBuildLoop) ui.routeBuildLoop.disabled = builder.waypoints.length < 2 || builder.waypoints[0] === builder.waypoints.at(-1);
    if (ui.routeBuildApply) ui.routeBuildApply.disabled = !draft?.valid;
    if (ui.routeBuildCopy) ui.routeBuildCopy.disabled = !draft?.code;
  }

  function updateMapZoom() {
    const free = race.phase === 'free';
    const zoomMap = getZoomMap();
    const mapOpen = getMapOpen();
    const district = districtMapActive();
    const archived = Boolean(mapReplay.external);
    if (district || archived) ui.elevationPanel.hidden = true;
    else updateElevationMap();
    const campus = getActiveCampus();
    const { labels } = mapDefinition(campus);
    ui.mapCompare.hidden = archived || district || !race.lastRun || builder.active;
    ui.mapCompare.setAttribute('aria-pressed', String(getShowMapComparison()));
    ui.mapZoom.hidden = archived || district || builder.active;
    ui.mapZoom.setAttribute('aria-pressed', String(zoomMap));
    setText(ui.mapZoom, zoomMap ? (free ? labels.freeZoom ?? labels.zoom : labels.zoom) : '看赛道');
    if (archived) {
      ui.stationList.hidden = true;
      ui.mapPlace.hidden = true;
      setText(ui.mapCourse,'复盘');
    } else if (district) {
      ui.stationList.hidden = true;
      setText(ui.mapCourse,'街区捉人');
    } else if (free) {
      ui.stationList.hidden = (!zoomMap && !mapOpen) || builder.active;
      if (mapOpen && !builder.active) renderMapStationExtras();
      setText(ui.mapCourse, builder.active ? '地图点选建线' : zoomMap ? courseTitle(race.event) : labels.free);
    }
    refreshBuilderUi();
  }

  function showVenueAction(venue) {
    selectedVenue = venue;
    if (!venueAction) return;
    const allow = Boolean(venue && canNavigateVenue?.() && !ui.mapScreen.classList.contains('phone-map'));
    venueAction.hidden = !allow;
    if (!allow || !venue) return;
    const isEn = getLanguage() === 'en';
    venueAction.style.setProperty('--venue-accent', VENUE_CATEGORY_META[venue.kind].color);
    setRawText(venueAction, `${isEn ? venue.enName : venue.name}　${isEn ? 'Navigate' : '导航'}`);
  }

  function openMap(show) {
    if(!show || !getMapOpen()) navigation?.reset();
    if (!show) {
      preview=null;
      showVenueAction(null);
      mapReplay.external = null;
      if (builder.active) resetBuilder(false);
      setText(ui.mapTitle,mapDefinition(getActiveCampus()).labels.title);
    }
    setMapOpen(show);
    updateMapZoom();
    ui.sceneHud.hidden = show;
    ui.mapScreen.hidden = !show;
    ui.miniButton.setAttribute('aria-expanded', String(show));
    if (show) setText(ui.mapReturn, race.phase === 'done' || (ShadowChase.active && !ShadowChase.isRunning()) ? '返回结算' : '返回骑行');
    if (show) {
      ui.stationList.hidden = Boolean(mapReplay.external) || builder.active || districtMapActive();
      if (!ui.stationList.hidden) renderMapStationExtras();
      redrawBigMap();
    } else {
      releaseMap(ui.bigMap);
      ui.mapPlace.hidden = true;
      ui.mapReplay.hidden = true;
      mapReplay.playing = false;
      mapReplay.lastDraw = null;
      mapReplay.frame = null;
    }
    if (!show && !getReady()) ui.notice.hidden = false;
  }

  function pickJunction(layout,event,x,z) {
    const [a,b]=layout.project([x,0,z]),[c,d]=layout.project([x+1,0,z]);
    const radius=event.pointerType==='touch'||event.sourceCapabilities?.firesTouchEvents?
      mapNavigation.touchRadius:mapNavigation.mouseRadius;
    return nearestNetworkNode(builder.network,x,z,radius/Math.hypot(c-a,d-b),layout.workshopNodes);
  }

  function pickVenue(layout, event) {
    const venues = mapVenuesFor(getActiveCampus());
    if (!venues.length) return null;
    const box = ui.bigMap.getBoundingClientRect();
    const cx = event.clientX - box.left, cy = event.clientY - box.top;
    let hit = null, best = 256;
    for (const venue of venues) {
      const [px, py] = layout.project([venue.entry[0], 0, venue.entry[1]]);
      const d2 = (px - cx) ** 2 + (py - cy) ** 2;
      if (d2 <= best) { best = d2; hit = venue; }
    }
    return hit;
  }

  function updateMapPlace(event) {
    if (mapReplay.external) return;
    const layout = mapCache.get(ui.bigMap);
    if (!layout || !getMapOpen()) return;
    const box = ui.bigMap.getBoundingClientRect();
    const [x, z] = layout.unproject(event.clientX - box.left, event.clientY - box.top);
    if (builder.active && builder.network) {
      const hit = pickJunction(layout,event,x,z);
      builder.hover=hit?.id;
      ui.mapPlace.hidden = !hit;
      if (hit) setRawText(ui.mapPlace, message`路口 ${translate(hit.label)}`);
      return;
    }
    const venue = pickVenue(layout, event);
    if (venue) {
      const isEn = getLanguage() === 'en';
      const meta = VENUE_CATEGORY_META[venue.kind];
      ui.mapPlace.hidden = false;
      setRawText(ui.mapPlace, `${isEn ? venue.enName : venue.name} · ${isEn ? meta.en : meta.zh}`);
      return;
    }
    const places = getCampusProvider(getActiveCampus())?.places;
    if (places) {
      let place = null, best = 49;
      for (const entry of places) {
        const gap = (entry.x - x) ** 2 + (entry.z - z) ** 2;
        if (gap < best) { best = gap; place = entry; }
      }
      if (place) {
        ui.mapPlace.hidden = false;
        const busStop = /^公交 · Stop (.+)$/.exec(place.use);
        const category = busStop ? message`公交站 ${busStop[1]}` : translate(place.use);
        setRawText(ui.mapPlace, translate(place.name) + ' ' + category);
        return;
      }
    }
    const block = buildingAt(x, z, 0);
    ui.mapPlace.hidden = !block;
    if (block) setRawText(ui.mapPlace, block.name ? (block.use ? translate(block.name) + ' ' + translate(block.use) : translate(block.name)) : translate(block.district || '校园楼栋'));
  }

  function handleMapClick(event) {
    if (mapReplay.external) return;
    if (!builder.active || !builder.network) {
      const layout = mapCache.get(ui.bigMap);
      const venue = layout && getMapOpen() ? pickVenue(layout, event) : null;
      showVenueAction(venue);
      updateMapPlace(event);
      return Boolean(venue);
    }
    const layout = mapCache.get(ui.bigMap);
    if (!layout || !getMapOpen()) return;
    const box = ui.bigMap.getBoundingClientRect();
    const [x, z] = layout.unproject(event.clientX - box.left, event.clientY - box.top);
    const hit = pickJunction(layout,event,x,z);
    if (!hit) {
      updateMapPlace(event);
      return;
    }
    builder.hover=hit.id;
    if (builder.waypoints.at(-1) === hit.id) {
      builder.waypoints.pop();
    } else {
      builder.waypoints.push(hit.id);
    }
    recomputeDraft();
    redrawBigMap();
    return true;
  }

  function setRouteBuilderActive(active) {
    if (!active) resetBuilder(false);
    else {
      setZoomMap(false);
      resetBuilder(true);
    }
    updateMapZoom();
    redrawBigMap();
  }

  function openRouteBuilder() {
    const supported = !mapReplay.external && !getOnlineRoom() && race.phase === 'free' && Boolean(networkForCampus(getActiveCampus()));
    if (supported && !builder.active) setRouteBuilderActive(true);
  }

  function initMapControls() {
    const clearHover=()=>{builder.hover=null;ui.mapPlace.hidden=true;};
    navigation=bindMapNavigation(ui.bigMap,{
      redraw:redrawBigMap,select:handleMapClick,clearHover,
      overview:()=>{setZoomMap(false);updateMapZoom();clearHover();},
      locate:()=>{
        if(getZoomMap()) {setZoomMap(false);updateMapZoom();redrawBigMap();}
        const layout=mapCache.get(ui.bigMap);
        return layout?[layout.project(race.rider.position)]:[];
      },
      fit:()=>{
        const layout=mapCache.get(ui.bigMap);
        if(!layout||!builder.network) return [];
        const points=builder.draft?.polyline?.length?builder.draft.polyline:builder.waypoints.map(id=>builder.network.points[id]);
        return points.map(([x,z])=>layout.project([x,0,z]));
      },
    });
    if (venueAction) {
      venueAction.addEventListener('click', () => {
        if (!selectedVenue) return;
        const id = selectedVenue.id;
        openMap(false);
        onNavigateVenue?.(id);
        focusStage();
      });
    }
    get('mapFold').onclick=()=>{
      ui.mapScreen.classList.toggle('fold-map');refreshBuilderUi();redrawBigMap();
    };
    ui.mapCompare.addEventListener('click', () => {
      const showComparison = !getShowMapComparison();
      setShowMapComparison(showComparison);
      ui.mapCompare.setAttribute('aria-pressed', String(showComparison));
      redrawBigMap();
    });
    ui.mapZoom.addEventListener('click', () => {
      navigation.reset();
      setZoomMap(!getZoomMap());
      updateMapZoom();
      ui.mapPlace.hidden = true;
      redrawBigMap();
    });
    ui.bigMap.addEventListener('pointermove', event => {
      if (!navigation.dragging() && (event.pointerType === 'mouse'||builder.active)) updateMapPlace(event);
    });
    ui.bigMap.addEventListener('pointerleave', clearHover);
    ui.mapRouteBuild?.addEventListener('click', () => setRouteBuilderActive(!builder.active));
    ui.routeBuildUndo?.addEventListener('click', () => {
      if (!builder.active || !builder.waypoints.length) return;
      builder.waypoints.pop();
      recomputeDraft();
      redrawBigMap();
    });
    ui.routeBuildLoop?.addEventListener('click', () => {
      if (!builder.active || builder.waypoints.length < 2) return;
      if (builder.waypoints[0] !== builder.waypoints.at(-1)) builder.waypoints.push(builder.waypoints[0]);
      recomputeDraft();
      redrawBigMap();
    });
    ui.routeBuildClear?.addEventListener('click', () => {
      if (!builder.active) return;
      builder.waypoints = [];
      recomputeDraft();
      redrawBigMap();
    });
    ui.routeBuildApply?.addEventListener('click', () => {
      const code = builder.draft?.code;
      if (!builder.active || !builder.draft?.valid || !code) return;
      const campus = getActiveCampus();
      const resolved = resolveRouteRef(code, {
        coursesByCampus, makeSeedCourse, networkFor: () => builder.network, makeNetworkCourse,
      });
      if (!resolved?.event) {
        if (ui.routeBuilderStatus) setText(ui.routeBuilderStatus, '未能生成该自选路线，请检查拐点。');
        return;
      }
      worldState.customCourses[campus] = resolved.event;
      resetBuilder(false);
      openMap(false);
      populateCoursePicker();
      selectCourse(resolved.event);
      focusStage();
    });
    ui.routeBuildCopy?.addEventListener('click', async () => {
      const code = builder.draft?.code;
      if (!code) return;
      try {
        await navigator.clipboard.writeText(code);
        if (ui.routeBuilderStatus) setText(ui.routeBuilderStatus, '已复制分享码。');
      } catch {
        get('routeDetails').open=true;
        if (ui.routeBuilderStatus) setText(ui.routeBuilderStatus, '选中并复制下方分享码。');
      }
    });
  }

  return {
    updateMapZoom,
    openMap,
    initMapControls,
    preview(place,arrival){
      const target=place?.venueId && place.mapId===getActiveCampus() ? { p: arrival ?? place.p } : resolvePlace(place);
      if(!target||!getMapOpen())return false;
      // A built-in activity can stop at a different entrance from the race gate.
      preview=arrival?{...target,p:arrival}:target;
      setZoomMap(false);
      navigation.reset();
      updateMapZoom();
      redrawBigMap();
      const layout=mapCache.get(ui.bigMap);
      if(!layout)return false;
      navigation.focus(layout.project(preview.p));
      return true;
    },
    currentOverlay,
    openRouteBuilder,
    resetBuilder,
    refreshBuilderUi,
  };
}
