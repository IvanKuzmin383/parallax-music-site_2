"""Pack pinned data/ru-* files from the repository credited in docs/word-stress.md.
Run python scripts/build-stress-dictionary.py <source-directory> at project root.
The stand-alone dictionary data is CC BY-SA 4.0, see public/stress/NOTICE.txt.
"""
from array import array
import gzip
import json
from pathlib import Path
import re
import sys

source = Path(sys.argv[1])
output = Path("public/stress")
output.mkdir(exist_ok=True)
vowels = "аеёиоуыэюя"
letters = {letter: i for i, letter in enumerate("абвгдежзийклмнопрстуфхцчшщъыьэюяё")}
words = array("I", [0x504d5331, 0, 0])
states = {}
# Each item is [stress offset from end, {letter: child address}].
stack = [[0, {}]]
previous = ""


def intern(node):
    stress, children = node
    edges = tuple(sorted((address << 6) | letters[letter] for letter, address in children.items()))
    key = (len(edges) << 8 | stress, *edges)
    if key not in states:
        states[key] = len(words)
        words.extend(key)
    return states[key]


def close_to(depth):
    while len(stack) > depth + 1:
        node = stack.pop()
        stack[-1][1][previous[len(stack) - 1]] = intern(node)


with gzip.open(source / "ru-stress-dict.gz", "rt", encoding="utf-8") as src:
    for row in src:
        word, mark = row.rstrip().split("\t")
        index = int(mark) - 1
        if not re.fullmatch("[а-яё]{2,100}", word) or word[index] not in vowels:
            continue
        if sum(ch in vowels for ch in word) < 2:
            continue
        assert previous < word
        shared = 0
        for a,b in zip(previous, word):
            if a != b:
                break
            shared += 1
        close_to(shared)
        for letter in word[shared:]:
            stack.append([0, {}])
        stack[-1][0] = len(word) - index
        words[2] += 1
        previous = word
close_to(0)
words[1] = intern(stack[0])
assert words.itemsize == 4 and len(words) < 2**26
print(words[2], "forms,", len(states), "states,", len(words)*4, "bytes")
if sys.byteorder != "little":
    words.byteswap()
data = gzip.compress(words.tobytes(), compresslevel=9, mtime=0)
(output / "ru-v1.bin").write_bytes(data)
print(len(data), "compressed bytes")

tables = {}
for key in ["class-a","locative"]:
    tables[key] = {}
    for row in (source / ("ru-" + key + ".tsv")).read_text(encoding="utf-8").splitlines():
        if not row or row.startswith("#"):
            continue
        word, *marks = row.split("\t")
        indexes = [int(n) - 1 for n in marks]
        if all(0 <= i < len(word) and word[i] in vowels for i in indexes):
            tables[key][word] = indexes
(output / "variants-v1.json").write_text(json.dumps(tables, ensure_ascii=False, separators=(",",":"))+"\n", encoding="utf-8")
