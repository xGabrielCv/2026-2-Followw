from datetime import datetime


class SigaaError(Exception):
    """Base de todos os erros do pacote."""


class AuthenticationFailed(SigaaError):
    """O CAS rejeitou as credenciais."""


class SessionExpired(SigaaError):
    """A sessão morreu e a operação não pôde ser recuperada."""


class SessionRenewed(SessionExpired):
    """A sessão foi renovada; o resource precisa reconstruir a operação JSF."""


class SigaaParseError(SigaaError):
    """O HTML não tem a estrutura esperada — provável mudança de layout."""


class LinkChoiceRequired(SigaaParseError):
    """A conta tem mais de um vínculo e falta escolher qual usar."""

    def __init__(self, links: list) -> None:
        super().__init__("A conta tem mais de um vínculo e nenhum foi escolhido.")
        self.links = links


class ClassroomUnavailable(SigaaParseError):
    """O SIGAA exibiu sua tela de erro interno ao abrir a turma."""


class ProfileUnavailable(SigaaError):
    """O SIGAA exibiu uma página de erro no lugar do perfil."""


class ProfileReadFailedAfterEdit(SigaaError):
    """O formulário confirmou a edição, mas a leitura do painel falhou."""

    def __init__(
        self, *, photo: str | None, bio: str | None, confirmed_at: datetime
    ) -> None:
        super().__init__("O SIGAA confirmou a edição, mas o painel está indisponível.")
        self.photo = photo
        self.bio = bio
        self.confirmed_at = confirmed_at


class ClassroomNotFound(SigaaError):
    """A turma não está no histórico do usuário."""


class NewsNotFound(SigaaError):
    """A notícia não está na listagem da turma solicitada."""


class MaterialNotFound(SigaaError):
    """O arquivo não está nos tópicos da turma solicitada."""


class InternshipNotFound(SigaaError):
    """A referência da oferta está inválida, expirada ou ambígua no mural."""


class SigaaSearchError(SigaaError):
    """O SIGAA recusou os filtros da busca e disse o porquê."""


class DocumentUnavailable(SigaaError):
    """O SIGAA recusou emitir o documento e disse o porquê."""


class MissingProfilePhoto(DocumentUnavailable):
    """A carteirinha exige foto no perfil do SIGAA."""


class RestaurantStatementUnavailable(SigaaError):
    """O SIGAA informou que o extrato do RU está indisponível."""


class EnrollmentProcessing(SigaaError):
    """O SIGAA suspendeu a consulta até o fim do processamento das matrículas."""


class GradesUnavailable(EnrollmentProcessing):
    """As notas voltam quando o processamento das matrículas terminar."""


class RestaurantStatementProcessing(
    EnrollmentProcessing, RestaurantStatementUnavailable
):
    """O extrato do RU volta quando o processamento das matrículas terminar."""
