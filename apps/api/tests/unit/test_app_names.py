"""O painel escreve o envio do aluno com as mesmas palavras do aplicativo."""

import re
from pathlib import Path
from typing import get_args

import pytest

from api.modules.admin import app_names as names
from api.modules.forum import service as forum
from api.modules.professor_reviews import service as reviews

WEB = Path(__file__).parents[3] / "web" / "src" / "lib"


@pytest.mark.parametrize(
    ("codes", "labels"),
    [
        (get_args(forum.PostTopic), names.TOPICS),
        (get_args(reviews.Attendance), names.ATTENDANCE),
        (get_args(reviews.Retake), names.RETAKE),
        (get_args(reviews.Modality), names.MODALITIES),
        (get_args(reviews.AssessmentKind), names.ASSESSMENTS),
        (get_args(reviews.Tag), names.TAGS),
        (tuple(reviews.ReviewCriteria.model_fields), names.CRITERIA),
    ],
)
def test_toda_opcao_tem_nome(codes, labels):
    assert set(codes) == set(labels)


@pytest.mark.parametrize(
    ("file", "constant", "labels"),
    [
        ("forum-kinds.ts", "TOPIC_LABELS", names.TOPICS),
        ("reviews.ts", "RETAKE_LABELS", names.RETAKE),
        ("reviews.ts", "MODALITY_LABELS", names.MODALITIES),
        ("reviews.ts", "ASSESSMENT_LABELS", names.ASSESSMENTS),
        ("reviews.ts", "TAG_LABELS", names.TAGS),
    ],
)
def test_os_nomes_sao_os_do_aplicativo(file, constant, labels):
    source = (WEB / file).read_text(encoding="utf-8")
    block = re.search(rf"{constant}[^=]*= \{{(.*?)\n\}};", source, re.DOTALL)
    assert block is not None
    assert dict(re.findall(r"(\w+): '([^']+)'", block.group(1))) == labels
