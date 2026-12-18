/**
 * Benchmark do cálculo do Wrapped (sem rede): `bun run tests/bench/wrapped-build.bench.ts`.
 * Não roda junto com os testes (o nome não termina em .test.ts).
 */
import { buildWrapped, type LessonInput, type YearClassroom } from '#/lib/wrapped/build';
import { periodFromKey } from '#/lib/wrapped/period';

const period = periodFromKey('2026');
if (!period) throw new Error('período inválido');

// pseudoaleatório fixo: a mesma carga em todas as execuções
let seed = 42;
const random = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;

function lessonsFor(semester: string, count: number): LessonInput[] {
    const start = Date.parse(
        semester.endsWith('.1') ? '2026-03-16T00:00:00Z' : '2026-08-10T00:00:00Z'
    );
    return Array.from({ length: count }, (_, index) => {
        const day = new Date(start + Math.floor(index / 2) * 86_400_000 * 2)
            .toISOString()
            .slice(0, 10);
        const missed = random() < 0.1;
        return {
            occurred_on: day,
            start_time: index % 3 === 0 ? '08:00:00' : index % 3 === 1 ? '10:00:00' : '19:00:00',
            end_time: index % 3 === 0 ? '09:50:00' : index % 3 === 1 ? '11:50:00' : '20:50:00',
            status: missed ? 'falta' : 'presente',
            absences: missed ? 2 : 0,
            marked: false
        } satisfies LessonInput;
    });
}

function scenario(classrooms: number, lessons: number, students: number): YearClassroom[] {
    return Array.from({ length: classrooms }, (_, index) => {
        const semester = index % 2 ? '2026.2' : '2026.1';
        return {
            id: `t${index}`,
            semester,
            code: `CIC${String(index).padStart(4, '0')}`,
            name: `Disciplina ${index}`,
            hours: 60,
            professors: [{ key: `p${index % 4}`, name: `Docente ${index % 4}`, photo: null }],
            grade: 'SS',
            schedule: '35T23 6M12',
            lessons: lessonsFor(semester, lessons),
            students: Array.from({ length: students }, (_, person) => ({
                key: `m${(person * 7 + index) % (students * 2)}`,
                name: `Colega ${person}`,
                photo: null
            }))
        } satisfies YearClassroom;
    });
}

function measure(label: string, input: YearClassroom[], runs = 200) {
    const run = () =>
        buildWrapped({
            period: period!,
            today: '2026-12-01',
            registration: 'm0',
            classrooms: input,
            entrySemester: '2024.1',
            integralization: 40,
            profile: { firstName: 'Ana', photo: null, course: null, period: 5 }
        });
    for (let warm = 0; warm < 20; warm++) run();
    const times: number[] = [];
    for (let index = 0; index < runs; index++) {
        const from = performance.now();
        run();
        times.push(performance.now() - from);
    }
    times.sort((a, b) => a - b);
    const median = times[Math.floor(times.length / 2)] ?? 0;
    const p95 = times[Math.floor(times.length * 0.95)] ?? 0;
    console.log(`${label.padEnd(34)} mediana ${median.toFixed(3)} ms · p95 ${p95.toFixed(3)} ms`);
}

measure('leve   (6 turmas, 40 aulas, 30 al.)', scenario(6, 40, 30));
measure('típico (10 turmas, 70 aulas, 50 al.)', scenario(10, 70, 50));
measure('pesado (16 turmas, 120 aulas, 120 al.)', scenario(16, 120, 120));
