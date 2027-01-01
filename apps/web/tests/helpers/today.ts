import { beforeEach, setSystemTime } from 'bun:test';

// Os exemplos dos testes são do semestre 2026.2. Sem isto, eles parariam de passar sozinhos quando o
// semestre virasse. Quem testa outra data chama `setSystemTime(data)`; quem precisa que o tempo passe,
// `setSystemTime()`. Não é preciso desfazer.
const TODAY = new Date('2026-12-15T15:00:00Z');

setSystemTime(TODAY);
beforeEach(() => {
    setSystemTime(TODAY);
});
