#!/usr/bin/env python3
"""Builds the web app's practice courses, opening courses and Road to 2000+ from the iOS app's bundled catalogues.

Usage: tools/build_practice_data.py <path to square-force-ios/iOS/SquareForce>

The web app reads only what it shows or checks: engine evidence the app keeps for its own audits
(evaluation hashes, verification blocks, portrait credits, sample game lists) is left out. The
selection rules match the app's loaders (BrilliantCatalog, OpeningTraps, WinningSacrifices,
LooksNaturalCatalog, DecisionCourse, DrawPracticeCatalog, MasterPracticeLesson).
"""
import json
import os
import sys

START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
SOURCE = sys.argv[1] if len(sys.argv) > 1 else '../square-force-ios/iOS/SquareForce'
OUT = os.path.join(os.path.dirname(__file__), '..', 'app', 'data')


def load(name):
    with open(os.path.join(SOURCE, name), encoding='utf-8') as handle:
        return json.load(handle)


def write(path, value):
    path = os.path.join(OUT, path)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as handle:
        json.dump(value, handle, ensure_ascii=False, separators=(',', ':'))
    return os.path.getsize(path)


def pick(item, keys):
    return {key: item[key] for key in keys if item.get(key) not in (None, '', [], {})}


# ---------- Moments: Brilliant Moves, Looks Natural, Crush the Opening, Winning Sacrifices ----------

MOMENT_KEYS = ['id', 'white', 'black', 'hero', 'date', 'event', 'context', 'root', 'history', 'fen', 'historicalMove',
               'explanation', 'takeaway', 'shortTakeaway', 'summary', 'materialPayoff', 'opening', 'prompt']


def moment_valid(moment, minimum):
    answers = moment.get('answers') or []
    verification = moment.get('verification') or {}
    return (verification.get('nativeValidated') and verification.get('depth', 0) >= 16 and answers
            and any(a['move'] == moment['historicalMove'] for a in answers)
            and len({a['move'] for a in answers}) == len(answers)
            and all(a['line'] and a['line'][0] == a['move'] and len(a['line']) == len(a['san']) and len(a['line']) >= minimum
                    and ((a.get('mate') or 0) > 0 or (a.get('cp') or 0) >= 150) for a in answers))


def slim_moment(moment):
    out = pick(moment, MOMENT_KEYS)
    out['answers'] = [pick(a, ['move', 'line', 'san', 'cp', 'mate', 'endsInMate', 'proof']) for a in moment['answers']]
    decisions = [
        {'line': d['line'], 'unique': (d.get('uniqueDepth') or 0) >= 18,
         'replies': [pick(r, ['move', 'reply', 'cp', 'mate']) for r in d['replies']]}
        for d in moment.get('decisions') or [] if d.get('depth', 0) >= 16]
    if decisions:
        out['decisions'] = decisions
    return out


def players_of(catalog, moments):
    used = {name for m in moments for name in (m['white'], m['black'], m['hero'])}
    return {key: pick(value, ['name', 'birthDate']) for key, value in catalog['players'].items() if key in used}


def moments_course(catalog, moments):
    return {'players': players_of(catalog, moments), 'items': [slim_moment(m) for m in moments]}


brilliant = load('BrilliantMoments.json')
brilliant_moments = [m for m in brilliant['moments'] if moment_valid(m, 5)]

opening = load('OpeningTraps.json')


def early_trap(moment):
    if moment['root'] != START or not moment['history'] or len(moment['history']) > 20:
        return False
    decisions = moment.get('decisions') or []
    for answer in moment['answers']:
        if len(moment['history']) + len(answer['line']) > 30:
            return False
        for ply in range(0, len(answer['line']), 2):
            prefix = answer['line'][:ply]
            if not any(d['line'] == prefix and (d.get('uniqueDepth') or 0) >= 18 and d.get('depth', 0) >= 16 for d in decisions):
                return False
    return True


opening_moments = sorted((m for m in opening['moments'] if moment_valid(m, 3) and early_trap(m)), key=lambda m: len(m['history']))

natural = load('LooksNatural.json')
natural_moments = []
for moment in natural['moments']:
    challenge = natural['challenges'].get(moment['id'])
    if not challenge or not moment_valid(moment, 3) or len(moment['answers']) != 1:
        continue
    natural_moments.append(moment)

sacrifices = load('WinningSacrifices.json')
by_id = {m['id']: m for m in brilliant['moments']}
sacrifice_moments = []
for entry in sacrifices['entries']:
    moment = by_id.get(entry['id'])
    if moment and moment['fen'] == entry['fen'] and len(entry['line']) >= 5 and entry['piece'] in 'nbrq' and entry['investment'] >= 2:
        sacrifice_moments.append(moment)

sizes = {}
sizes['brilliant'] = write('practice/brilliant.json', moments_course(brilliant, brilliant_moments))
sizes['opening'] = write('practice/opening.json', moments_course(opening, opening_moments))
course = moments_course(natural, natural_moments)
for item in course['items']:
    challenge = natural['challenges'][item['id']]
    item['opponentSAN'] = challenge['opponentSAN']
    item['temptation'] = challenge['temptation']
sizes['natural'] = write('practice/natural.json', course)
course = moments_course(brilliant, sacrifice_moments)
pieces = {e['id']: (e['piece'], e['investment']) for e in sacrifices['entries']}
for item in course['items']:
    item['piece'], item['investment'] = pieces[item['id']]
sizes['sacrifices'] = write('practice/sacrifices.json', course)

# ---------- Decisions: Exchange Decisions, Defend Your King, Before You Move, Road to 2000+ ----------

LINE_KEYS = ['line', 'san', 'cues', 'cp', 'mate', 'why', 'consequence']


def slim_entry(entry):
    out = pick(entry, ['id', 'topic', 'stage', 'title', 'root', 'history', 'fen', 'prompt', 'hint', 'success'])
    if entry.get('arrival'):
        out['arrival'] = pick(entry['arrival'], ['root', 'history'])
    out['answers'] = [pick(a, LINE_KEYS) for a in entry['answers']]
    out['comparisons'] = [pick(a, LINE_KEYS) for a in entry.get('comparisons') or []]
    teaching = entry.get('teaching')
    if isinstance(teaching, list):
        out['teaching'] = teaching
    return out


def decision_valid(entry, prefix, plies):
    answers = entry.get('answers') or []
    return (entry['id'].startswith(prefix) and entry.get('stage') in ('discover', 'contrast', 'apply') and entry.get('prompt')
            and answers and all(1 <= len(a['line']) <= plies and len(a['line']) == len(a['san']) and len(a['cues']) == len(a['line']) + 1
                                for a in answers + (entry.get('comparisons') or [])))


for name, file, prefix, plies in [('exchanges', 'ExchangeDecisions.json', 'exchange-v3-', 10),
                                  ('king-defense', 'KingDefense.json', 'king-defense-v1-', 32),
                                  ('before-you-move', 'BeforeYouMove.json', 'before-you-move-v1-', 32)]:
    entries = [slim_entry(e) for e in load(file)['entries'] if decision_valid(e, prefix, plies)]
    sizes[name] = write(f'practice/{name}.json', {'items': entries})

# ---------- Save a Draw ----------

draws = load('DrawPractice.json')
items = []
for p in draws['positions']:
    item = pick(p, ['id', 'group', 'title', 'fen', 'prompt', 'setup', 'hint', 'line', 'moves', 'replies', 'drawLine', 'drawReason'])
    if p.get('refutations'):
        item['refutations'] = {move: pick(r, ['line', 'message']) for move, r in p['refutations'].items()}
    if p.get('drawAlternatives'):
        item['drawAlternatives'] = p['drawAlternatives']
    items.append(item)
sizes['draws'] = write('practice/draws.json', {'items': items})

# ---------- Grandmasters ----------

MASTERS = [('magnus-carlsen', 'Magnus', 'Carlsen', '#527E70', '#142E28'), ('hikaru-nakamura', 'Hikaru', 'Nakamura', '#577BA8', '#17263D'),
           ('alireza-firouzja', 'Alireza', 'Firouzja', '#765587', '#321D3D'), ('fabiano-caruana', 'Fabiano', 'Caruana', '#94603D', '#3C261C'),
           ('gukesh-dommaraju', 'Gukesh', 'Dommaraju', '#3B787B', '#183D43'), ('r-praggnanandhaa', 'R.', 'Praggnanandhaa', '#88576A', '#412537'),
           ('anish-giri', 'Anish', 'Giri', '#686B96', '#282C48')]


def master_valid(lesson):
    scores = lesson['analysis']['scores']
    return (lesson.get('sampleGames', 0) > 0 and len(lesson.get('hints') or []) == 2 and lesson['analysis'].get('depth', 0) >= 12 and scores
            and all((s.get('cp') is not None) != (s.get('mate') is not None) and s['pv'][0] == s['move'] for s in scores)
            and len({s['move'] for s in scores}) == len(scores))


def slim_master(lesson):
    out = pick(lesson, ['id', 'kind', 'title', 'prompt', 'hints', 'idea', 'takeaway', 'rootFEN', 'prefix', 'fen', 'side', 'historicalMove',
                        'sampleGames', 'sourceURL', 'sourceWhite', 'sourceBlack', 'sourceDate'])
    out['history'] = [pick(h, ['move', 'san', 'games', 'wins', 'draws', 'losses']) for h in lesson['history']]
    out['scores'] = [pick(s, ['move', 'san', 'cp', 'mate', 'pv', 'lineSAN', 'explanation', 'practicePlies']) for s in lesson['analysis']['scores']]
    return out


by_master = {key: [] for key, *_ in MASTERS}
for lesson in load('MasterPractice.json')['lessons']:
    if lesson['player'] in by_master and master_valid(lesson):
        by_master[lesson['player']].append(lesson)
manifest = load('learning/master-practice/catalog.json')
for key, *_ in MASTERS:
    path = os.path.join(SOURCE, 'learning/master-practice', key + '.ndjson')
    course = manifest['courses'].get(key)
    if not course or not os.path.exists(path):
        continue
    with open(path, encoding='utf-8') as handle:
        extra = [json.loads(line) for line in handle if line.strip()]
    extra = [l for l in extra if l['player'] == key and master_valid(l)]
    if len(extra) == course['moments']:
        known = {l['id'] for l in by_master[key]}
        by_master[key] += [l for l in extra if l['id'] not in known]
index = []
for key, first, last, tint, shade in MASTERS:
    lessons = by_master[key]
    if not lessons:
        continue
    sizes['masters/' + key] = write(f'practice/masters/{key}.json', {'items': [slim_master(l) for l in lessons]})
    index.append({'id': key, 'first': first, 'last': last, 'tint': tint, 'shade': shade, 'count': len(lessons)})
write('practice/masters/index.json', index)

# ---------- Road to 2000+ ----------

road = load('learning/roadmap/index.json')
lessons = []
for lesson in road['lessons']:
    path = os.path.join(SOURCE, 'learning/roadmap', lesson['id'] + '.json')
    if not os.path.exists(path):
        continue
    with open(path, encoding='utf-8') as handle:
        detail = json.load(handle)
    entries = [slim_entry(e) for e in detail['entries'] if decision_valid(e, 'opening-roadmap-v1-', 50)]
    if not entries:
        continue
    write(f'road/traps/{lesson["id"]}.json', {'items': entries})
    lessons.append(pick(lesson, ['id', 'title', 'opening', 'side', 'chapter', 'variation', 'previewFEN', 'risk', 'summary', 'temptation',
                                 'defense', 'plan']) | {'exercises': [e['id'] for e in entries]})
sizes['road/index'] = write('road/traps.json', {'lessons': lessons})
# Traps you meet (For you): the tempting move and the answers of each kept trap, matched against the player's games.
kept_traps = {lesson['id'] for lesson in lessons}
encounters = load('learning/roadmap/encounters.json')
sizes['road/encounters'] = write('road/encounters.json', {'version': encounters['version'],
                                                          'lines': [line for line in encounters['lines'] if line['id'] in kept_traps]})

playbooks = load('learning/playbooks/index.json')['openings']
outplay, outplay_ids = [], []
for opening in playbooks:
    detail = load(f'learning/playbooks/{opening["resource"]}.json')
    entries = [slim_entry(e) for e in detail['entries'] if decision_valid(e, 'opening-playbook-v2-', 32)]
    lessons = [pick(l, ['id', 'title', 'chapter', 'side', 'optional', 'previewFEN', 'goal']) for l in detail['lessons']]
    write(f'road/outplay/{opening["id"]}.json', {'title': detail['title'], 'subtitle': detail.get('subtitle'), 'lessons': lessons, 'items': entries})
    outplay_ids += [l['id'] for l in lessons]
    outplay.append(pick(opening, ['id', 'title', 'family', 'summary']) | {'subtitle': detail.get('subtitle'), 'count': len(lessons)})
write('road/outplay.json', {'openings': outplay})
write('road/outplay-lessons.json', outplay_ids)

for skill in ('see-ahead', 'master-plan'):
    detail = load(f'learning/skills/{skill}.json')
    prefix = 'roadmap-calculation-v1-' if skill == 'see-ahead' else 'roadmap-strategy-v1-'
    entries = [slim_entry(e) for e in detail['entries'] if decision_valid(e, prefix, 32)]
    lessons = [pick(l, ['id', 'title', 'chapter', 'side', 'optional', 'previewFEN', 'goal']) for l in detail['lessons']]
    sizes['road/' + skill] = write(f'road/{skill}.json', {'title': detail['title'], 'subtitle': detail['subtitle'], 'lessons': lessons, 'items': entries})

# Totals for Learn's course cards, so Learn doesn't download every course to count it.
with open(os.path.join(OUT, 'puzzles.json'), encoding='utf-8') as handle:
    mates = [p['id'] for p in json.load(handle) if 'mate' in p['themes']]
write('practice/index.json', {
    'brilliant': len(brilliant_moments), 'natural': len(natural_moments), 'opening': len(opening_moments),
    'sacrifices': len(sacrifice_moments), 'exchanges': len(load('ExchangeDecisions.json')['entries']),
    'kingDefense': len(json.load(open(os.path.join(OUT, 'practice/king-defense.json')))['items']),
    'beforeYouMove': len(json.load(open(os.path.join(OUT, 'practice/before-you-move.json')))['items']),
    'exchanges': len(json.load(open(os.path.join(OUT, 'practice/exchanges.json')))['items']),
    'draws': len(draws['positions']), 'masters': sum(m['count'] for m in index), 'checkmates': len(mates), 'mateIds': mates,
    'road': len(json.load(open(os.path.join(OUT, 'road/traps.json')))['lessons'])})

# ---------- Opening courses: the lines an opening lesson practises, per side ----------

def route_allowed(definition, ref, color):
    """The same checks OpeningCourse's loader makes before it offers a route."""
    line, endpoint = definition.get('line') or [], definition.get('endpoint') or {}
    if not line or not all(len(m) in (4, 5) for m in line):
        return False
    if (definition.get('extension') or {}).get('mode') == 'exact-history-saved-stockfish':
        forcing = endpoint.get('complete') is True and (
            (endpoint.get('kind') == 'mate' and endpoint.get('reason') == 'native-checkmate')
            or (endpoint.get('kind') == 'forcing' and endpoint.get('reason') == 'prepared-material-payoff'))
        limit = 50 if forcing else 40
    else:
        limit = 40 if endpoint.get('kind') == 'mate' else 28
    if len(line) > limit:
        return False
    cue = ref.get('cuePly')
    return cue is None or (0 < cue < len(line) and (cue - 1) % 2 == (1 if color == 'w' else 0))


openings = load('OpeningCourses.json')
if openings.get('version') == 2:
    definitions = openings['definitions']
    for record in openings['courses']:
        if record['root'] != START:
            continue
        routes = {}
        for color in ('w', 'b'):
            seen, out = set(), []
            for ref in record['routes'].get(color, []):
                definition = definitions.get(ref['id'])
                if not definition or definition['id'] != ref['id'] or ref['id'] in seen or not route_allowed(definition, ref, color):
                    continue
                seen.add(ref['id'])
                endpoint = definition.get('endpoint') or {}
                route = {'id': ref['id'], 'title': definition['title'], 'line': definition['line'], 'group': ref.get('group')}
                route.update(pick(ref, ['cuePly', 'cue', 'introduction', 'conclusion', 'coreOrder']))
                if ref.get('adjacent'):
                    route['adjacent'] = True
                if ref.get('isCore'):
                    route['core'] = True
                if ref.get('canonicalMain'):
                    route['main'] = True
                if endpoint.get('complete', endpoint.get('kind') == 'mate'):
                    route['complete'] = True
                if endpoint.get('planID'):
                    route['plan'] = endpoint['planID']
                out.append(route)
            routes[color] = out
        unavailable = {color: side['reason'] for color, side in (record.get('unavailableSides') or {}).items() if side.get('reason')}
        sizes['openings/' + record['lessonID']] = write(f"openings/{record['lessonID']}.json",
                                                        {'title': record['title'], 'routes': routes, 'unavailable': unavailable})


for name, size in sizes.items():
    print(f'{name:28} {size / 1e6:6.2f} MB')

