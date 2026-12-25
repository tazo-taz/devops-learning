import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';

// SYNC call to the users service: we wait for its answer.
@Injectable()
export class UsersClient {
  // http://users = name of the Kubernetes Service
  private readonly baseUrl = process.env.USERS_URL ?? 'http://users';

  async assertExists(userId: number): Promise<void> {
    let status: number;
    try {
      const res = await fetch(`${this.baseUrl}/users/${userId}`, {
        signal: AbortSignal.timeout(3000), // don't hang if users is stuck
      });
      status = res.status;
    } catch {
      throw new ServiceUnavailableException('users service is not reachable');
    }
    if (status === 404) throw new BadRequestException(`user ${userId} does not exist`);
    if (status !== 200) throw new ServiceUnavailableException(`users service answered ${status}`);
  }
}
