"""Build the Dragon Education page using repository-local assets."""
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent.parent
source = (ROOT / 'dev/quests.src.html').read_text(encoding='utf-8')
assets = {'EGG': 'egg', 'DINO_FALLBACK': 'dragon_fallback'}
assets.update({f'S_{name.upper()}': f's_{name}' for name in (
    'math', 'russian', 'english', 'nature', 'programming'
)})
assets.update({f'Q_{name.upper()}': name for name in (
    'logic', 'chess', 'banner', 'chest100', 'bolt_big', 'bolt_sm',
    'dragon_greeting', 'dragon_reward', 'target',
    'tab_home', 'tab_chat', 'tab_target', 'tab_trophy', 'tab_me'
)})
for key, name in assets.items():
    path = f'assets/{name}.svg'
    if not (ROOT / path).is_file():
        raise FileNotFoundError(path)
    source = source.replace(f'__{key}__', path)
source = source.replace('__THREE__', 'assets/three.min.js')
source = source.replace('__ZAVR_MODEL__', 'assets/zavr-model.js')
source = source.replace('__ZAVR_CLASSIC__', 'assets/zavr-model-classic.js')
source = source.replace('__ZAVR_V3__', 'assets/zavr-model-v3.js')
source = source.replace('__ZAVR_MESHY__', 'assets/zavr-model-meshy.js')
source = source.replace('__ZAVR_RIG__', 'assets/zavr-model-rig.js')
source = source.replace('__VOICE_MAP__', 'null')
left = re.findall(r'__[A-Z0-9_]+__', source)
if left:
    raise ValueError(f'Unresolved placeholders: {left}')
head_end = source.index('</style>') + len('</style>')
page = (
    '<!doctype html>\n<html lang="ru">\n<head>\n'
    '<meta charset="utf-8">\n'
    '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n'
    + source[:head_end] + '\n</head>\n<body>\n'
    + source[head_end:] + '\n</body>\n</html>\n'
)
(ROOT / 'index.html').write_text(page, encoding='utf-8')
# Вариант «только реплики»: Завр отвечает на тапы, мини-квестов и боя нет.
talk = page.replace('</head>', "<script>window.ZAVR_MODE='talk'</script>\n</head>", 1)
(ROOT / 'talk.html').write_text(talk, encoding='utf-8')
# Вариант «новая озвучка»: только реплики, фоновые звуки игры и только новые записанные реплики Завра.
voice = page.replace('</head>', "<script>window.ZAVR_MODE='talk';window.ZAVR_VOICE='new'</script>\n</head>", 1)
voice = voice.replace('<title>Dragon Education — Квесты с Завром</title>', '<title>Завр с новой озвучкой — Dragon Education</title>', 1)
(ROOT / 'talk-voice.html').write_text(voice, encoding='utf-8')
# Вариант «Завр в квестах»: вид — треть экрана, чистая площадка, новая озвучка, после победы — открытый сундук.
home = page.replace('</head>', "<script>window.ZAVR_HOME=1;window.ZAVR_VOICE='new';window.ZAVR_SAT=.8</script>\n</head>", 1)
home = home.replace('<title>Dragon Education — Квесты с Завром</title>', '<title>Завр в квестах — Dragon Education</title>', 1)
(ROOT / 'home.html').write_text(home, encoding='utf-8')
print('Built index.html, talk.html, talk-voice.html and home.html — Dragon Education')
