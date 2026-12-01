import { PrismaClient } from '@prisma/client';

function assertTestEnv() {
  const dbUrl = process.env.DATABASE_URL || '';
  const directUrl = process.env.DIRECT_URL || '';
  if (!dbUrl.includes('ipdlrfenyofhievppkfv') || !directUrl.includes('ipdlrfenyofhievppkfv')) {
    throw new Error('SAFETY ABORT: This script may ONLY run against test project ipdlrfenyofhievppkfv');
  }
}

const CLASSES_DATA: Array<{ name: string; sections: string[] }> = [
  { name: 'Class 1', sections: ['A', 'B'] },
  { name: 'Class 2', sections: ['A', 'B'] },
  { name: 'Class 3', sections: ['A', 'B'] },
  { name: 'Class 4', sections: ['A', 'B'] },
  { name: 'Class 5', sections: ['A', 'B'] },
  { name: 'Class 6', sections: ['A', 'B'] },
  { name: 'Class 7', sections: ['A', 'B'] },
  { name: 'Class 8', sections: ['A', 'B'] },
  { name: 'Class 9', sections: ['A', 'B', 'C'] },
  { name: 'Class 10', sections: ['A', 'B', 'C'] },
  { name: 'Class 11', sections: ['A(CS)', 'B(BIO - MATHS)', 'C(ARTS)'] },
  { name: 'Class 12', sections: ['A(CS)', 'B(BIO - MATHS)', 'C(BIO - CS)', 'D(ARTS)'] },
];

const ALL_A_AND_SENIOR = [
  'Class 1|A',
  'Class 2|A',
  'Class 3|A',
  'Class 4|A',
  'Class 5|A',
  'Class 6|A',
  'Class 7|A',
  'Class 8|A',
  'Class 9|A',
  'Class 10|A',
  'Class 11|A(CS)',
  'Class 11|B(BIO - MATHS)',
  'Class 11|C(ARTS)',
  'Class 12|A(CS)',
  'Class 12|B(BIO - MATHS)',
  'Class 12|C(BIO - CS)',
  'Class 12|D(ARTS)',
];

const CLASSES_1_TO_10_A = [
  'Class 1|A',
  'Class 2|A',
  'Class 3|A',
  'Class 4|A',
  'Class 5|A',
  'Class 6|A',
  'Class 7|A',
  'Class 8|A',
  'Class 9|A',
  'Class 10|A',
];

const SUBJECTS_DATA: Array<{ name: string; code: string; classKeys: string[] }> = [
  {
    name: 'ACCOUNTANCY',
    code: 'ACC002',
    classKeys: ['Class 11|C(ARTS)', 'Class 12|C(BIO - CS)', 'Class 12|D(ARTS)'],
  },
  {
    name: 'BIOLOGY',
    code: 'BO003',
    classKeys: ['Class 11|B(BIO - MATHS)', 'Class 12|B(BIO - MATHS)', 'Class 12|C(BIO - CS)'],
  },
  {
    name: 'CHEMISTRY',
    code: 'CH002',
    classKeys: [
      'Class 11|A(CS)',
      'Class 11|B(BIO - MATHS)',
      'Class 12|A(CS)',
      'Class 12|B(BIO - MATHS)',
      'Class 12|C(BIO - CS)',
    ],
  },
  {
    name: 'COMMERCE',
    code: 'CM003',
    classKeys: ['Class 11|C(ARTS)', 'Class 12|C(BIO - CS)', 'Class 12|D(ARTS)'],
  },
  {
    name: 'COMPUTER APPLICATION',
    code: 'CA004',
    classKeys: ['Class 11|C(ARTS)', 'Class 12|D(ARTS)'],
  },
  {
    name: 'COMPUTER SCIENCE',
    code: 'CS004',
    classKeys: ['Class 11|A(CS)', 'Class 12|A(CS)', 'Class 12|C(BIO - CS)', 'Class 4|A'],
  },
  {
    name: 'ECONOMICS',
    code: 'EC001',
    classKeys: ['Class 11|C(ARTS)', 'Class 12|C(BIO - CS)', 'Class 12|D(ARTS)'],
  },
  {
    name: 'ENGLISH',
    code: 'ENG002',
    classKeys: ALL_A_AND_SENIOR,
  },
  {
    name: 'MATHEMATICS',
    code: 'MAT001',
    classKeys: [
      ...CLASSES_1_TO_10_A,
      'Class 11|A(CS)',
      'Class 11|B(BIO - MATHS)',
      'Class 12|A(CS)',
      'Class 12|B(BIO - MATHS)',
    ],
  },
  {
    name: 'PHYSICS',
    code: 'PH001',
    classKeys: [
      'Class 11|A(CS)',
      'Class 11|B(BIO - MATHS)',
      'Class 12|A(CS)',
      'Class 12|B(BIO - MATHS)',
      'Class 12|C(BIO - CS)',
      'Class 8|A',
    ],
  },
  {
    name: 'PT',
    code: '-',
    classKeys: ALL_A_AND_SENIOR,
  },
  {
    name: 'SCIENCE',
    code: 'SCI002',
    classKeys: CLASSES_1_TO_10_A,
  },
  {
    name: 'SOCIAL SCIENCE',
    code: 'SOCI001',
    classKeys: CLASSES_1_TO_10_A,
  },
  {
    name: 'TAMIL',
    code: 'TAM001',
    classKeys: ALL_A_AND_SENIOR,
  },
];

async function main() {
  assertTestEnv();
  const prisma = new PrismaClient({
    datasources: { db: { url: process.env.DIRECT_URL } },
  });

  try {
    await prisma.$connect();

    const classMap = new Map<string, string>();
    let classesCreated = 0;

    for (const cls of CLASSES_DATA) {
      for (const section of cls.sections) {
        let existing = await prisma.class.findFirst({
          where: { name: cls.name, section },
        });
        if (!existing) {
          existing = await prisma.class.create({
            data: { name: cls.name, section, isActive: true },
          });
          classesCreated++;
        }
        classMap.set(`${cls.name}|${section}`, existing.id);
      }
    }

    let subjectsCreated = 0;
    for (const subj of SUBJECTS_DATA) {
      for (const key of subj.classKeys) {
        const classId = classMap.get(key);
        if (!classId) {
          throw new Error(`Missing class mapping for ${key}`);
        }
        const existing = await prisma.subject.findFirst({
          where: { classId, name: subj.name },
        });
        if (!existing) {
          await prisma.subject.create({
            data: {
              name: subj.name,
              code: subj.code,
              classId,
              isActive: true,
            },
          });
          subjectsCreated++;
        }
      }
    }

    const totalClasses = await prisma.class.count({ where: { isActive: true } });
    const totalSubjects = await prisma.subject.count({ where: { isActive: true } });

    console.log(
      JSON.stringify(
        {
          targetProject: 'ipdlrfenyofhievppkfv',
          classesCreatedNow: classesCreated,
          subjectsCreatedNow: subjectsCreated,
          totalActiveClassSections: totalClasses,
          totalActiveSubjectMappings: totalSubjects,
        },
        null,
        2
      )
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
