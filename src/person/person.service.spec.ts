import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { PersonService } from './person.service';
import { Person } from '../entities/person.entity';
import { Relationships } from '../entities/relationships.entity';

describe('PersonService', () => {
  let service: PersonService;

  const mockPersonRepository = {
    create: jest.fn(),
    save: jest.fn(),
    find: jest.fn(),
    findOne: jest.fn(),
    preload: jest.fn(),
    createQueryBuilder: jest.fn(() => ({
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getOne: jest.fn(),
      getManyAndCount: jest.fn(),
    })),
  };

  const mockRelationshipsRepository = {
    create: jest.fn(),
    save: jest.fn(),
    find: jest.fn(),
    findOne: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PersonService,
        {
          provide: getRepositoryToken(Person),
          useValue: mockPersonRepository,
        },
        {
          provide: getRepositoryToken(Relationships),
          useValue: mockRelationshipsRepository,
        },
      ],
    }).compile();

    service = module.get<PersonService>(PersonService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('getMyChildren queries Relationships repository via find()', async () => {
    mockRelationshipsRepository.find.mockResolvedValue([
      {
        relatedPerson: {
          id: 'child-1',
          name: 'Asha',
          username: 'asha_1',
          yob: 2012,
          role: 'user',
          createdAt: new Date('2026-11-01T00:00:00Z'),
          deletedAt: null,
        },
      },
    ]);

    const children = await service.getMyChildren('educator-1');
    expect(mockRelationshipsRepository.find).toHaveBeenCalledWith({
      where: { personId: 'educator-1', relationType: 'educator' },
      relations: ['relatedPerson'],
    });
    expect(children).toHaveLength(1);
    expect(children[0].id).toBe('child-1');
  });
});
