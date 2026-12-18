#!/usr/bin/env python3
"""Build and sign the two iPhone Shortcuts for Climb (macOS only: uses the `shortcuts` command to sign).

  CLIMB_KEY=<sync key> python3 scripts/shortcuts.py OUT_DIR [BASE_URL]

Writes "Climb Watch Sync.shortcut" (Apple Health -> /api/health) and "Climb Lock.shortcut" (/api/lock -> alert and
Home Screen). The key is written into the files, so never commit them; the key itself comes only from the environment.
Open a file on the Mac to add it to Shortcuts; iCloud copies it to the iPhone.
shortcut: hand-written Shortcuts plist; if Apple changes an action's format, the action loads blank and must be
picked again on the phone (check the three "Find Health Samples" types after import).
"""
import os, plistlib, subprocess, sys, uuid

KEY = os.environ['CLIMB_KEY']
OUT = sys.argv[1]
BASE = (sys.argv[2] if len(sys.argv) > 2 else 'https://climb-navy.vercel.app').rstrip('/')

U = lambda: str(uuid.uuid4()).upper()
def ref(uid, name):  # an earlier action's output
    return {'Type': 'ActionOutput', 'OutputUUID': uid, 'OutputName': name}
def tok(*parts):  # text with embedded variables; parts are str or ref dicts
    s, att = '', {}
    for p in parts:
        if isinstance(p, str): s += p
        else: att[f'{{{len(s)}, 1}}'] = p; s += '￼'
    return {'Value': {'string': s, 'attachmentsByRange': att}, 'WFSerializationType': 'WFTextTokenString'}
def var(uid, name):
    return {'Value': ref(uid, name), 'WFSerializationType': 'WFTextTokenAttachment'}
def act(ident, **params):
    return {'WFWorkflowActionIdentifier': 'is.workflow.actions.' + ident, 'WFWorkflowActionParameters': params}
def health(uid, kind, today, latest):
    t = [{'Bounded': True, 'Operator': 4, 'Property': 'Type', 'Removable': False, 'Values': {'Enumeration': {'Value': kind, 'WFSerializationType': 'WFStringSubstitutableState'}}}]
    if today: t.append({'Operator': 1002, 'Property': 'Start Date', 'Removable': True, 'Values': {'Unit': 4}})  # "is today"
    p = {'UUID': uid, 'WFContentItemFilter': {'Value': {'WFActionParameterFilterPrefix': 1, 'WFActionParameterFilterTemplates': t}, 'WFSerializationType': 'WFContentPredicateTableTemplate'}}
    if latest: p |= {'WFContentItemSortProperty': 'Start Date', 'WFContentItemSortOrder': 'Latest First', 'WFContentItemLimitEnabled': True, 'WFContentItemLimitNumber': 1.0}
    return act('filter.health.quantity', **p)
def total(uid, of):
    return act('statistics', UUID=uid, WFStatisticsOperation='Sum', Input=var(of, 'Health Samples'))
field = lambda k, v: {'WFItemType': 0, 'WFKey': tok(k), 'WFValue': v}
def post(uid, path, fields):
    return act('downloadurl', UUID=uid, WFURL=BASE + path, WFHTTPMethod='POST', ShowHeaders=True, WFHTTPBodyType='JSON',
               WFHTTPHeaders={'Value': {'WFDictionaryFieldValueItems': [field('Authorization', tok('Bearer ' + KEY))]}, 'WFSerializationType': 'WFDictionaryFieldValue'},
               WFJSONValues={'Value': {'WFDictionaryFieldValueItems': [field('key', tok(KEY))] + fields}, 'WFSerializationType': 'WFDictionaryFieldValue'})

def save(name, actions, color):
    plist = {'WFWorkflowActions': actions, 'WFWorkflowClientVersion': '2607.0.2', 'WFWorkflowMinimumClientVersion': 900, 'WFWorkflowMinimumClientVersionString': '900',
             'WFWorkflowIcon': {'WFWorkflowIconStartColor': color, 'WFWorkflowIconGlyphNumber': 59511}, 'WFWorkflowImportQuestions': [],
             'WFWorkflowInputContentItemClasses': [], 'WFWorkflowOutputContentItemClasses': [], 'WFWorkflowTypes': [], 'WFWorkflowHasShortcutInputVariables': False}
    raw, out = os.path.join(OUT, '.unsigned.shortcut'), os.path.join(OUT, name + '.shortcut')
    with open(raw, 'wb') as f: plistlib.dump(plist, f, fmt=plistlib.FMT_BINARY)
    try: subprocess.run(['shortcuts', 'sign', '-m', 'anyone', '-i', raw, '-o', out], check=True, capture_output=True)
    finally: os.remove(raw)
    print(out)

# Watch sync: today's steps, active energy and distance (sums), latest heart rate, and a weigh-in only if logged today.
S, SS, E, ES, D, DS, HR, W, DT, NET = (U() for _ in range(10))
save('Climb Watch Sync', [
    health(S, 'Steps', True, False), total(SS, S),
    health(E, 'Active Energy', True, False), total(ES, E),
    health(D, 'Walking + Running Distance', True, False), total(DS, D),
    health(HR, 'Heart Rate', False, True),
    health(W, 'Weight', True, True),
    act('format.date', UUID=DT, WFDateFormatStyle='Custom', WFDateFormat='yyyy-MM-dd', WFDate=tok({'Type': 'CurrentDate'})),
    post(NET, '/api/health', [field('date', tok(ref(DT, 'Formatted Date'))), field('steps', tok(ref(SS, 'Statistics'))),
                              field('active_kcal', tok(ref(ES, 'Statistics'))), field('distance_km', tok(ref(DS, 'Statistics'))),
                              field('resting_hr', tok(ref(HR, 'Health Samples'))), field('weight_kg', tok(ref(W, 'Health Samples')))]),
    act('showresult', Text=tok(ref(NET, 'Contents of URL'))),
], 4282601983)

# App lock: ask Climb; if it says locked, show why and send him to the Home Screen.
NET, ST, MSG, G = U(), U(), U(), U()
save('Climb Lock', [
    post(NET, '/api/lock', []),
    act('getvalueforkey', UUID=ST, WFDictionaryKey='state', WFInput=var(NET, 'Contents of URL')),
    act('conditional', GroupingIdentifier=G, WFControlFlowMode=0, WFCondition=4, WFConditionalActionString='locked',
        WFInput={'Type': 'Variable', 'Variable': var(ST, 'Dictionary Value')}),
    act('getvalueforkey', UUID=MSG, WFDictionaryKey='message', WFInput=var(NET, 'Contents of URL')),
    act('alert', WFAlertActionTitle='Climb', WFAlertActionMessage=tok(ref(MSG, 'Dictionary Value')), WFAlertActionCancelButtonShown=False),
    act('returntohomescreen'),
    act('conditional', GroupingIdentifier=G, WFControlFlowMode=2, UUID=U()),
], 4292093695)
