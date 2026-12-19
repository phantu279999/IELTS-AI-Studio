"""Import helpers and local speech. No network TTS dependency."""
import csv
import io
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile
import re
import time
from openpyxl import load_workbook
from fastapi import HTTPException

HEADERS = {
    "word":"word", "term":"word", "từ":"word", "từ vựng":"word", "english":"word",
    "nghĩa":"meaning_vi", "nghĩa tiếng việt":"meaning_vi", "meaning":"meaning_vi",
    "vietnamese":"meaning_vi", "example":"example_sentence", "ví dụ":"example_sentence",
    "pos":"part_of_speech", "ghi chú":"note", "loại từ":"part_of_speech",
    "phiên âm":"ipa", "chủ đề":"topic", "dịch ví dụ":"translation",
}
COLUMNS = ["word","meaning_vi","ipa","part_of_speech","example_sentence","translation",
           "collocations","definition","synonyms","antonyms","family","topic","note"]


def parse_rows(data: bytes, ext: str):
    if len(data)>2*1024*1024:
        raise HTTPException(413,"Tệp tối đa 2 MB.")
    book = None
    try:
        if ext=="xlsx":
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                if sum(x.file_size for x in archive.infolist())>16*1024*1024:
                    raise ValueError()
            book=load_workbook(io.BytesIO(data), read_only=True, data_only=True, keep_links=False)
            sheet=book.worksheets[0]
            if (sheet.max_row or 0)>501:
                raise HTTPException(422,"Trang đầu tối đa 501 dòng kể cả tiêu đề.")
            rows=sheet.iter_rows(values_only=True, max_col=len(COLUMNS), max_row=502)
        elif ext in ("csv","txt","tsv"):
            text=data.decode("utf-8-sig")
            first=text.splitlines()[0]
            delim="\t" if "\t" in first else ";" if ";" in first else "," if ext=="csv" else "\t"
            rows=csv.reader(io.StringIO(text), delimiter=delim)
        else:
            raise HTTPException(422,"Dùng .xlsx, .csv, .tsv hoặc .txt.")
        columns=None
        parsed=[]
        for row in rows:
            cells=[str(x).strip() if x is not None else "" for x in row]
            if not any(cells):
                continue
            if columns is None:
                keys=[HEADERS.get(s.casefold(),s.casefold()) for s in cells]
                if "word" in keys and (ext!="txt" or len(keys)>1):
                    columns=keys
                    continue
                columns=COLUMNS
            entry={k:v for k,v in zip(columns,cells) if v and k in COLUMNS}
            if entry.get("word"):
                parsed.append(entry)
            if len(parsed)>500:
                raise HTTPException(422,"Mỗi lần nhập tối đa 500 từ.")
        if not parsed:
            raise ValueError()
        return parsed
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(422,"Không đọc được tệp. Kiểm tra cột word, định dạng XLSX hoặc văn bản UTF-8.") from exc
    finally:
        if book:
            book.close()


def synthesize(text, locale, folder):
    voice={"en-US":"en-us","en-GB":"en-gb","vi-VN":"vi"}[locale]
    engine=shutil.which("espeak-ng") or shutil.which("espeak")
    if not engine and (locale!="en-US" or not shutil.which("ffmpeg")):
        raise HTTPException(503,"Máy chủ chưa có giọng này. Hãy chọn giọng trình duyệt.")
    key=hashlib.sha256(f"tts1/{engine}/{voice}/{text}".encode()).hexdigest()
    directory=Path(folder).resolve()
    directory.mkdir(parents=True,exist_ok=True)
    path=directory/(key+".wav")
    if path.exists():
        return path.read_bytes(),True
    with tempfile.TemporaryDirectory(dir=directory) as tmp:
        wav=Path(tmp)/"speech.wav"
        if engine:
            args=[engine,"-v",voice,"-s","150","--stdin","-w",str(wav)]
        else:
            # Local English fallback on systems built with the FFmpeg flite filter.
            (Path(tmp)/"input.txt").write_text(text,encoding="utf8")
            args=["ffmpeg","-loglevel","error","-f","lavfi","-i",
                  "flite=textfile=input.txt:voice=slt","-t","60","speech.wav"]
        try:
            subprocess.run(args,input=text.encode(),cwd=tmp if not engine else None,
                           stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=15,check=True)
            audio=wav.read_bytes()
            if not audio.startswith(b"RIFF") or len(audio)<100:
                raise ValueError()
            os.replace(wav,path)
        except (ValueError,OSError,subprocess.SubprocessError) as exc:
            raise HTTPException(503,"Không tạo được giọng đọc. Thử giọng trình duyệt.") from exc
    # Bound retention for the local audio cache.
    for item in directory.glob("*.wav"):
        try:
            if time.time()-item.stat().st_mtime>30*86400:
                item.unlink(missing_ok=True)
        except OSError:
            continue
    return audio,False
